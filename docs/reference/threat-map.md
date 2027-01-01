---
title: Threat map
description: Every way into a BeechCMS deployment, what the code does about each one, the gaps still open, and what the operator must do before launch.
type: reference
---

# Threat map

The surfaces through which a request can reach a BeechCMS Worker, with a risk rating, the defenses in the code and what is left to the operator. It comes from reading `apps/api/src` and is not a penetration test. For a real deployment, have an authorized penetration test done before launch.

Ratings combine how reachable a surface is (anonymous, keyed, authenticated) with what a successful attack would expose:

| Rating | Meaning |
| :--- | :--- |
| High | Reachable without credentials, or a success exposes the whole instance or its personal data |
| Medium | Needs a credential or a narrow precondition, or a success is limited to one area |
| Low | Hard to reach, or a success has little impact |

For the mechanics behind the defenses quoted here, see [Security stack](/reference/security-stack), [Roles and permissions](/manage/roles-permissions) and [Confidential data](/features/confidential-data).

## The request pipeline

Every request crosses the same global middleware before it reaches a router (`apps/api/src/factory.ts`):

1. Repository, seed registry, storage, queue, auth providers, rate limiters and observability are injected.
2. CORS: only origins in `CORS_ORIGINS` and same-origin requests get CORS headers (any `localhost` origin too, outside `ENV=production`). Credentials are allowed, methods and headers are listed explicitly.
3. Security headers on every non-`/admin` response: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy` and `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'`.

From there a request takes one of these paths:

| Prefix | Gate | Section |
| :--- | :--- | :--- |
| `/auth/*`, `/oauth/*` | None (each handler protects itself) | [Login and session](#_1-login-and-session), [First-run setup](#_2-first-run-setup), [Password reset](#_3-password-reset), [Invitations](#_4-invitation-redeem), [OAuth](#_5-oauth-authorization-server) |
| `/api/v1/public/*` | Schema revision, per-IP rate limit, API key | [Public API](#_6-public-api-reads-and-keyed-writes), [Public forms](#_7-public-form-submissions) |
| `/api/media/:key` | None | [Media serving](#_9-media-serving) |
| `/api/webhooks/qstash` | QStash signature | [Inbound webhooks](#_11-inbound-webhooks) |
| `/api/custom/public/*` | None | [Custom routes](#_13-developer-custom-routes) |
| `/api/custom/*` | Admin JWT, active account | [Custom routes](#_13-developer-custom-routes) |
| `/api/*` | JWT or OAuth token, OAuth scope gate, RBAC, agent intent gate | [Protected API](#_8-protected-cms-api), [Uploads](#_10-dashboard-uploads) |
| `/admin/*` | None (static SPA) | [Dashboard](#_14-dashboard-spa) |

## Surfaces

### 1. Login and session

`POST /auth/login`, `POST /auth/mfa/verify`, `POST /auth/refresh`, `POST /auth/logout` (`apps/api/src/auth/auth.app.ts`). Anonymous. Rating: High.

| Threat | Defense in code |
| :--- | :--- |
| Password guessing | Dual-key token bucket before any database read: per IP (10, refill 1 every 5 s) and per account (5, refill 1 every 10 s). Malformed bodies still charge the IP bucket. Behind it, a durable window of 10 checks per account per 15 minutes in D1, shared by every Worker instance ([details](/reference/security-stack#password-attempt-window)). |
| Account enumeration | Same `401 Invalid credentials` for unknown user, wrong password and inactive account; bcrypt runs against `DUMMY_PASSWORD_HASH` when the user does not exist, so timing matches. |
| Second-factor guessing | Separate stricter IP and account buckets, plus a durable window of 5 checks per account per 15 minutes stored in D1 (`user_mfa`), shared by every Worker instance. Each refusal is the same generic `401`. |
| Token theft | Access JWT lives 15 minutes, in memory only. Refresh token is opaque, stored as SHA-256, sent as an `HttpOnly`, `SameSite=Strict` cookie scoped to `/auth`, `Secure` on HTTPS requests. |
| Refresh token replay | Single-use rotation: the new token is written first, the old one revoked atomically; a second use of a revoked token revokes the new one and answers `401`. |
| Forged JWT | `HS256` locked, `typ: JWT` enforced. In `ENV=production` the development `JWT_SECRET` value is refused at startup (`auth-providers.middleware.ts`). |
| Stale authority | The JWT names the account only; permissions are read from the database on every request, so a role change or a deactivation applies at once. |

Open gaps:

- Per-instance limiters. Of these, only the IP login and token refresh buckets can be backed by a Cloudflare binding (`LOGIN_RATE_LIMITER`, `REFRESH_RATE_LIMITER`). The other buckets are in memory per Worker isolate (`middleware/rate-limit.middleware.ts`), so a distributed guesser gets more than their nominal budget. The bounds that hold everywhere are the durable per-account windows: 10 password checks and 5 code checks per 15 minutes. Configure the `LOGIN_RATE_LIMITER` binding in production.
- No password strength rule beyond 8 to 128 characters and 72 UTF-8 bytes. Encourage operators to turn on [two-factor authentication](/manage/two-factor-authentication) for every account with `manage_users` or `manage_seeds`.

### 2. First-run setup

`GET /auth/setup`, `POST /auth/setup` (`features/setup/index.ts`). Anonymous until the first account exists. Rating: High until setup is done, then Low.

| Threat | Defense in code |
| :--- | :--- |
| Takeover before the operator completes setup | Outside `ENV=development`, `POST /auth/setup` requires the operator's `SETUP_TOKEN` secret in the `X-Setup-Token` header, compared in constant time (`requireSetupToken`, `403 setup-token-invalid`). Without the secret, setup is closed (`503 setup-token-not-configured`). The wizard receives the token in the URL fragment, which is not sent to the server. |
| Takeover of a fresh instance | `requireSetupOpen` refuses with `403` as soon as `users` has a row; `createInitialAdmin` writes the admin and its Super Admin assignment in one batch, so a race has one winner. |
| Flooding the endpoint | Per-IP `setup` limiter (5, refill 1 every 10 s), checked before anything else; can be backed by `SETUP_RATE_LIMITER`. |
| Information leak | Once an admin exists, `GET /auth/setup` answers only `{ needsSetup: false }`, without the environment flags. |

Operator action. Deploy with `ENV=production`: with `ENV=development` no token is asked, and whoever reaches the URL first becomes Super Admin. Treat the token as a password until setup is done; afterwards it is useless and the secret can be deleted.

### 3. Password reset

`POST /auth/forgot-password`, `POST /auth/reset-password` (`features/password-reset/`). Anonymous. Rating: Medium.

| Threat | Defense in code |
| :--- | :--- |
| Account enumeration | Always `200 { success: true }`; for a known account the token write and the email run after the response, so timing matches. |
| Mail bombing | Dual-key limiter: per IP (5, refill 1 every 20 s) and per address (3, refill 1 every 50 s). |
| Token guessing or reuse | Random UUID token, stored as SHA-256, 30-minute lifetime, single use; issuing a new one invalidates the pending ones. |
| Planting a password on a disabled account | Deactivated accounts get the same `200` and no token. |

Operator action. Set `APP_URL`. Without it the reset link is built from the request origin.

### 4. Change of email

`/api/settings/email-change` (`features/settings/email-change.router.ts`). Any signed-in account, on itself. Rating: Medium.

| Threat | Defense in code |
| :--- | :--- |
| Taking over an account from an open session | The request needs the password, and a code with two-factor active. The current address is told at once, and resetting the password drops the request. |
| A mistyped address | The account keeps its email until the link is used, and the link works only from a session of the account that asked. |
| Account enumeration | An address in use gets the same response, pending request and notice as a free one. Whether it is in use is checked after the response, and no link is sent then. |
| Mail bombing | `emailChangeAccount` limiter per account (3, refill 1 every 50 s). |
| Token guessing or reuse | Random 256-bit token, stored as SHA-256, one-hour lifetime, single use, one pending request per account. |
| Access kept through the old address | The change signs out every other session and cancels the pending password reset links in the same transaction. |

Operator action. Set `APP_URL`. Without it the link is built from the request origin.

### 5. Invitation redeem

`GET /auth/invitations/:token`, `POST /auth/invitations/accept` (`features/rbac/invitations.public.ts`). Anonymous with a token. Rating: Medium.

| Threat | Defense in code |
| :--- | :--- |
| Token guessing | Token stored as SHA-256 with an expiry; per-IP `acceptInvitation` limiter (in-memory per isolate). |
| Privilege escalation through a stale invitation | At redeem time the issuer must still be active and still hold `manage_users` on the scope and be able to grant every permission of the role; otherwise `409`. |
| Partial writes | Account, assignment and invitation consumption are one atomic write. |

### 6. OAuth authorization server

`GET /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke`, plus the consent APIs behind the admin JWT (`features/oauth/`). Used by `@beechcms/mcp` and the CLI. Rating: Medium.

| Threat | Defense in code |
| :--- | :--- |
| Code interception | Authorization code flow with PKCE, 60-second code lifetime, registered `redirect_uri` checked. |
| Over-broad tokens | Partial grant at consent: each scope is issued only if the owner holds the authority behind it. Effective permission is scope ∩ the owner's RBAC. |
| Token reaching sensitive operations | `oauthScopeMiddleware` is fail-closed: an operation missing from `OPERATION_CATALOG`, or marked excluded (password, sessions, profile, secret rotation, user creation), is refused whatever the token holds. |
| Agent mistakes and prompt injection | The agent intent gate turns destructive requests (and publishing in production) into a pending intent a human approves in the dashboard. Intents expire after 10 minutes, and when the app is disconnected. An approval is refused if the entry or draft changed after the request. |

Residual risk. The MCP grant is cached in `~/.beechcms/mcp-tokens.json` with a 30-day refresh token. Anything running as the same OS user can read it. The intent gate guards against mistakes, not against a hostile process on the developer's machine. Revoke unused clients under **Settings → Connected apps**. The `oauthToken` limiters are in-memory per isolate.

### 6. Public API: reads and keyed writes

`GET /api/v1/public/:seed`, `PUT|PATCH /api/v1/public/:seed/edit/:id`, public search (`public/`). Rating: Medium.

| Threat | Defense in code |
| :--- | :--- |
| Unauthorised access | `X-API-Key` compared in constant time. The publishable key can only read; every write needs the secret key. In any `ENV` other than `development` the development secret value `beech_sk_dev` is refused. |
| Reading what is not meant to be public | A seed must be publicly exposed and allow the operation; `internal` and `restricted` fields and every field with `policies.public: false` are stripped from reads and refused on writes. Confidential and hashed values never leave through this API. |
| Scraping and abuse | Per-IP, per-seed token buckets: reads 60 (refill 1/s), writes 10 (refill 1 every 5 s); can be backed by `PUBLIC_READ_RATE_LIMITER` and `PUBLIC_WRITE_RATE_LIMITER` (these fail open). |
| Injection | Every D1 query is a prepared statement; payloads go through `sanitizePublicPayload`, which validates each field against its branch type. |

Operator action. The publishable key is meant to be embedded in a browser, so treat every seed with `allowPublicRead` as world-readable. Keep the secret key server-side only.

### 7. Public form submissions

`POST /api/v1/public/:seed/add`, `GET /api/v1/public/timetrap/token`, `GET /api/v1/public/:seed/schema` (`public/handlers/public-add.ts`). Anonymous by design. Rating: High.

| Threat | Defense in code |
| :--- | :--- |
| Bot spam | Honeypot decoy fields (a hit is logged as `security_alert`), a signed single-use Time-Trap token (at least 1.5 s, at most 1 h old, claimed atomically), and the public write limiter. |
| Publishing through a form | Anonymous submissions land as `draft` unless the seed sets `defaultPublicStatus`; the client's `status` is ignored without the secret key. |
| Writing protected fields | `internal`, `restricted` and `public: false` fields are refused with `422`. |
| Linking to private entries | An anonymous `relation` id must name a published entry of a Seed with `allowPublicRead`; any other answers as an unknown id. |
| File content | The route stores no file: `attachments` and inline files in a `file` Branch are refused with `400`. |
| Duplicate submissions | Optional `Idempotency-Key` with a request fingerprint; a reused key with a different payload is `409`. |

Open gaps:

- The origin check is advisory. `ALLOWED_ORIGINS` is enforced only when the request carries `Origin` or `Referer`; a script that sends neither passes. The real defenses are the Time-Trap, the honeypot and the rate limit, and a scripted bot can fetch a Time-Trap token and wait 1.5 seconds. For forms that attract spam, put [Turnstile](https://developers.cloudflare.com/turnstile/) or a WAF rule in front.

### 8. Protected CMS API

Every route under `/api/*` in `routes.ts` (content, drafts, trash, seeds, schema, settings, RBAC, automations, search, stats, widgets, media library). Rating: Medium (needs a valid account).

| Threat | Defense in code |
| :--- | :--- |
| Missing or forged credential | `authMiddleware` accepts the admin JWT or an OAuth access token; anything else is `401`. `/api/search` accepts only the Dashboard JWT. |
| Doing more than the role allows | `permissionMiddleware` is fail-closed: every route names a permission and a scope, resolved from the account's assignments on each request. Deactivated accounts are refused `403 account_disabled` even with an unexpired JWT. |
| Escalation through role editing | A role can never be authored or granted beyond the author's own authority; the last global administrator cannot be removed. |
| Leaking confidential fields through aggregates | Widgets and stats only aggregate, filter, sort or group on columns the actor could read raw (`features/widget/widget-access.ts`); encrypted columns cannot be grouped. |
| Re-authentication for sensitive settings | Settings that change credentials need a fresh password or code within a 5-minute confirmation window tied to the session. |
| Injection in schema changes | Seed changes are planned as DDL by the engine from validated definitions; destructive changes (drop, rename, retype) are refused on the additive path. |

### 9. Media serving

`GET /api/media/:key` (`features/upload/index.ts`, `serveMediaHandler`). Anonymous. Rating: Medium.

| Threat | Defense in code |
| :--- | :--- |
| Path traversal | The key is decoded, stripped of `..` and leading slashes and limited to `[a-zA-Z0-9._-/]`. |
| Serving unconfirmed or rejected uploads | `media_objects` is the allowlist: an object with no row answers `404` before any R2 read. |
| Reading a private file | A file is public only while a public field of a published entry references it. Every other file answers `404` without a valid HMAC grant (`kid`, `exp`, `sig`), minted only by the authenticated API. See [Who can read a file](/features/media-engine#who-can-read-a-file). |
| Cached copies of a file that was deleted or made private | With `CF_ZONE_ID` and `CF_API_TOKEN` set, the file and its variants are purged from Cloudflare through a durable queue with retries. |
| Stored XSS through uploads | SVG, `text/*`, XML, XHTML and JavaScript are forced to `application/octet-stream` with `Content-Disposition: attachment`; responses carry `nosniff`. |

Open gaps:

- A grant is a bearer link. Whoever holds the signed URL of a private file can open it until it expires: 15 to 30 minutes from the API, 24 hours in a webhook or an email.
- Some copies outlive a deletion. The automatic purge needs `CF_ZONE_ID` and `CF_API_TOKEN` and reaches Cloudflare only. Copies in browsers and in other CDNs stay for up to a year. Files left by older releases need the [one-time sweep](/features/media-engine#sweeping-files-with-no-record).

### 10. Dashboard uploads

`POST /api/upload/presign`, `POST /api/upload/confirm`, `GET /api/upload/download-url/:key`, `DELETE /api/upload/:key`, the media library routes. Authenticated with `media:*` permissions. Rating: Medium.

| Threat | Defense in code |
| :--- | :--- |
| Oversized uploads | Size checked at presign and again at confirm against `MAX_UPLOAD_BYTES` (default 50 MB, hard cap 500 MB); the presigned PUT is bound to the declared length and type and expires in 15 minutes. |
| Disallowed or disguised types | MIME allowlist at presign and confirm; for binary formats the first 512 stored bytes must match the declared type, otherwise the object is deleted. |
| Adopting someone else's object | Confirm accepts only keys in the generated format. |
| Worker parsing bytes | The proxied `POST /api/upload` is refused in production; the Worker only signs. |
| Deleting a file still in use | Deletion goes through one checked path that refuses files referenced by content unless the caller acknowledges it. |

Open gap. Dashboard uploads are not scanned for malware. Text formats (CSV, plain text) have no signature to check.

### 11. Inbound webhooks

`POST /api/webhooks/qstash` (`features/webhooks/`). Anonymous with a signature. Rating: Low.

The Upstash signature is verified against the current and next signing keys before the body is parsed; the payload is validated with `createNotificationSchema` and deduplicated on `Upstash-Message-Id`. Without both signing keys the route answers `500` and does nothing. The only effect of a valid call is an in-app notification.

### 12. Outbound webhooks and automations

Automation `webhook` actions (`features/automations/executors/webhook.executor.ts`). Authored by accounts with `manage_automations`. Rating: Low.

| Threat | Defense in code |
| :--- | :--- |
| SSRF to internal hosts | Outside `development`, the URL must be `https:` and its hostname must not be private (`isPrivateHost`), checked right before the request. Redirects are not followed. 8-second timeout. |
| Forged deliveries to the receiver | When `WEBHOOK_SECRET` is set, the body is signed in `X-BeechCMS-Signature`; without it a warning is logged once and deliveries are unsigned. |
| An automation doing more than its author may | Create and update require the author's own rights on every content type the automation reads or writes, and `manage_seeds` to read a hidden or masked field; the field rule is checked again at each run. |
| Header credentials read back | Header values are encrypted at rest and never returned; a stored value is kept only for the same URL. |
| Template injection into the body | Interpolated values are JSON-escaped. |

Residual risk. The host check works on the hostname, not on the resolved address, so a public name that resolves to a private address is not caught. On Cloudflare Workers private networks are not reachable by default, which limits the impact. Set `WEBHOOK_SECRET` in production.

### 13. Developer custom routes

`/api/custom/public/*` and `/api/custom/*` (`BeechConfig.customRoutes`). Rating: depends on the code a developer writes.

The protected router gets the admin JWT and active-account check, but not RBAC, the OAuth scope gate or the intent gate. The public router gets nothing. Rate limits, input validation and authorization in custom routes are the developer's job.

### 14. Dashboard SPA

`/admin/*`, served from Workers Assets. Rating: Medium.

The SPA sets its own headers: `X-Frame-Options: DENY`, `nosniff`, a referrer policy and a CSP. The CSP allows `script-src 'self' 'unsafe-inline'` and `connect-src`/`img-src` to any `http:` and `https:` origin, so it does not stop an injected inline script. Defense against stored XSS rests on React's escaping. Tightening the CSP (nonces or hashes, an explicit `connect-src`) is an open hardening item.

## Open findings

The gaps above, in one list. None is a known exploited vulnerability; each is a place where the protection is weaker than a reader might assume.

| # | Finding | Surface | Rating | Suggested fix |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Copies of deleted media can stay in browsers and in CDNs other than Cloudflare for up to a year | [Media serving](#_9-media-serving) | Low | Accept as residual; keep files that must be revocable private |
| 2 | The IP buckets for login and second factor, and the OAuth token and invitation limiters, are per isolate; only the per-account password and code windows hold everywhere | [Login](#_1-login-and-session) | Low | Configure `LOGIN_RATE_LIMITER`; accept the rest as residual |
| 3 | Uploaded files are not scanned for malware ([#628](https://github.com/fdemusso/BeechCMS/issues/628)) | [Uploads](#_10-dashboard-uploads) | High | Scan before the file is served, or mark it quarantined until clean |
| 4 | Dashboard CSP allows inline scripts | [Dashboard](#_14-dashboard-spa) | Medium | Nonce-based CSP, explicit `connect-src` |
| 5 | Form origin check passes requests without `Origin`/`Referer` | [Forms](#_7-public-form-submissions) | Low | Document as advisory; offer Turnstile |
| 6 | Webhook host check is name-based | [Outbound webhooks](#_12-outbound-webhooks-and-automations) | Low | Accept as residual on Workers |

## Before launch

Operator checklist, in addition to [Environments](/manage/environments). Variables are described in [Configuration](/reference/configuration).

- [ ] Setup completed by the operator (it needs the `SETUP_TOKEN` secret)
- [ ] `ENV=production`, and generated values for `JWT_SECRET`, `BEECH_SECRET_KEY`, `PRIVACY_MASTER_KEY`, `MFA_ENCRYPTION_KEY`, `PUBLIC_TIME_TRAP_SECRET`, `WEBHOOK_SECRET`, all set with `wrangler secret put`
- [ ] `CORS_ORIGINS` and `APP_URL` set to the real origins
- [ ] Rate limiter bindings configured: `LOGIN_RATE_LIMITER`, `REFRESH_RATE_LIMITER`, `FORGOT_PASSWORD_RATE_LIMITER`, `RESET_PASSWORD_RATE_LIMITER`, `SETUP_RATE_LIMITER`, `PUBLIC_READ_RATE_LIMITER`, `PUBLIC_WRITE_RATE_LIMITER`
- [ ] Two-factor authentication on every administrator account
- [ ] `CF_ZONE_ID` and `CF_API_TOKEN` set, so deleted and private files leave the Cloudflare cache
- [ ] Every seed with public read, add or edit reviewed field by field for `classification` and `policies.public`
- [ ] Penetration test run by an authorised third party against a staging copy, with every finding closed or accepted in writing
