---
title: Security stack
description: The authentication, permission, rate limit, header and key mechanisms of the Worker, in the order a request meets them.
type: reference
---

# Security stack

The mechanisms of the Worker, in the order a request meets them. For threats and open gaps, see the [threat map](/reference/threat-map).

## Order of checks

| Step | Applies to |
|---|---|
| [Rate limiters](#rate-limits) are created | Every request |
| [CORS](#cors) | Every request |
| [Security headers](#security-headers) | Every response |
| Public chain: schema revision, rate limit, [API key](#public-api-keys) | `/api/v1/public/*` |
| Protected chain: [authentication](#authentication), [OAuth scope](#oauth), [permission](#permissions), media grant, [agent intent](#agent-intents) | `/api/*` |

The full middleware list is in [Architecture](/reference/architecture#middleware-order).

## CORS

| Setting | Value |
|---|---|
| Allowed origins | `CORS_ORIGINS` (default `http://localhost:5173`), the Worker's own origin, and `localhost` or `127.0.0.1` on any port when `ENV` is not `production` |
| Methods | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` |
| Request headers | `Content-Type`, `Authorization`, `X-API-Key`, `Idempotency-Key`, `X-Setup-Token`, `X-Time-Trap`, `If-Match`, `If-None-Match` |
| Credentials | Allowed |

## Security headers

API responses:

| Header | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; frame-ancestors 'none'` |
| `X-Frame-Options` | `DENY` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `geolocation=(), microphone=(), camera=()` |

The Dashboard under `/admin` has its own policy:

```text
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http: https:; media-src 'self' http: https:; connect-src 'self' http: https:; frame-ancestors 'none'
```

## Public API keys

Requests to the Public API carry `X-API-Key`. The publishable key allows `GET`, `HEAD` and `OPTIONS`; other methods need the secret key. These routes need no key: `/health`, the Time-Trap token, `GET /:seed/schema` and `POST /:seed/add`.

```bash
curl http://localhost:8789/api/v1/public/posts -H "X-API-Key: beech_pk_dev"
```

| Status | Problem type | Cause |
|---|---|---|
| `401` | `public-api-key-unauthorized` | Missing or wrong key |
| `403` | `public-api-secret-key-required` | Write with the publishable key |
| `403` | `public-api-not-configured` | No key is configured |
| `403` | `public-api-dev-secret-key` | `beech_sk_dev` outside `ENV=development` |

See the [permission model](/reference/public-api#permission-model) for the Seed flags.

## Authentication

### Session tokens

| Token | Format | Lifetime | Storage |
|---|---|---|---|
| Access | JWT, HS256, claims `sub`, `email`, `name`, `surname`, `sid` | 900 seconds | Sent as `Authorization: Bearer` |
| Refresh | Opaque | 7 days, replaced on each use | SHA-256 hash in D1; cookie `refresh_token` |

The cookie is `HttpOnly`, `SameSite=Strict`, `Path=/auth`, and `Secure` on HTTPS requests. `JWT_SECRET` must be at least 32 bytes, and the development value is refused when `ENV=production`. `JWT_ISSUER` and `JWT_AUDIENCE` set the `iss` and `aud` claims.

A missing or invalid token answers `401` with `{"error":"Unauthorized"}`. `/api/search` accepts the session token only, not OAuth tokens.

### Passwords

Passwords are hashed with bcrypt at 10 rounds. A login for an unknown account still compares against a dummy hash, and both failures answer `401` `Invalid credentials`.

### Two-factor codes

After the password, an account with two-factor authentication receives a challenge valid for 5 minutes. TOTP secrets are encrypted with AES-GCM under `MFA_ENCRYPTION_KEY`, and each 30-second code is accepted once. An account has 5 code attempts per 15 minutes; see [attempt limits](/manage/two-factor-authentication#attempt-limits-and-the-lockout-trade-off).

A password confirmation for a sensitive action lasts 300 seconds.

### OAuth

| Item | Lifetime |
|---|---|
| Authorization code, with PKCE | 60 seconds |
| Access token, opaque | 900 seconds |
| Refresh token | 30 days |

An OAuth request outside its scopes answers `403` `insufficient_scope`. See the [OAuth API](/reference/oauth-api).

### Setup token

The setup routes require the `X-Setup-Token` header to match `SETUP_TOKEN`, except when `ENV=development`.

| Status | Code | Cause |
|---|---|---|
| `503` | `setup-token-not-configured` | `SETUP_TOKEN` is not set |
| `403` | `setup-token-invalid` | Wrong header |
| `403` | `setup-already-done` | The first account exists |

## Permissions

Every protected route is listed with its requirement: a permission at the global or Seed scope, a permission at any scope, or a signed-in user. A route that is not listed is refused.

| `403` `error` | Cause |
|---|---|
| `forbidden` | The account lacks the permission |
| `account_disabled` | The account is disabled |
| `route_not_registered` | The route has no requirement |

The body is `{ error, error_description }`. Roles and permissions are described in [Roles and permissions](/manage/roles-permissions).

Custom routes under `/api/custom` require a signed-in, active account and no permission. Routes under `/api/custom/public` have no authentication.

## Agent intents

A change planned by an agent is stored as an intent that expires after 600 seconds, or as soon as the app is disconnected. It keeps the version of the entry or draft it acts on, so an approval never overwrites a later edit. A request body over 262144 bytes answers `413` `intent_body_too_large`. See [approval lifecycle](/reference/mcp-server#approval-lifecycle-beech-confirm).

## Rate limits

Each limiter is a token bucket. The bucket lives in the memory of one Worker isolate. Authentication limiters can also use a Cloudflare rate limit binding, shared across isolates; the two limits both apply.

| Limiter | Burst | Refill per second | Binding |
|---|---|---|---|
| `login` | 10 | 0.2 | `LOGIN_RATE_LIMITER` |
| `loginAccount` | 5 | 0.1 | |
| `tokenRefresh` | 20 | 0.5 | `REFRESH_RATE_LIMITER` |
| `forgotPassword` | 5 | 0.05 | `FORGOT_PASSWORD_RATE_LIMITER` |
| `forgotPasswordAccount` | 3 | 0.02 | |
| `resetPassword` | 5 | 0.1 | `RESET_PASSWORD_RATE_LIMITER` |
| `setup` | 5 | 0.1 | `SETUP_RATE_LIMITER` |
| `acceptInvitation` | 10 | 0.2 | |
| `publicApiRead` | 60 | 1 | `PUBLIC_READ_RATE_LIMITER` |
| `publicApiWrite` | 10 | 0.2 | `PUBLIC_WRITE_RATE_LIMITER` |
| `oauthToken` | 20 | 0.5 | |
| `oauthTokenAccount` | 10 | 0.2 | |
| `rotateFieldAttempt` | 5 | 0.1 | |
| `mfaVerify` | 5 | 0.05 | |
| `mfaVerifyAccount` | 5 | 1/60 | |
| `reauth` | 10 | 0.2 | |
| `reauthAccount` | 5 | 0.1 | |
| `emailChangeAccount` | 3 | 0.02 | |

If a binding call fails, the public API limiters let the request through and the others refuse it. `DISABLE_RATE_LIMITS` turns limiting off only when `ENV=development`.

The Public API limits per client IP, Seed and limiter. It sends `X-RateLimit-Limit` and `X-RateLimit-Remaining`, and answers `429` `rate-limit-exceeded` with `Retry-After`.

## Password attempt window

An account has 10 password attempts per 15 minutes, counted in D1 under a SHA-256 hash of the normalized email address. Login and password confirmations (re-authentication, turning off two-factor authentication, changing the password or requesting a new email) share the count. The next attempt answers `429` with `Retry-After`, even with the right password. A successful attempt or a completed password reset clears the count.

A cron run deletes elapsed rows.

To clear an account's count by hand:

```bash
KEY=$(printf '%s' 'user@example.com' | shasum -a 256 | cut -d' ' -f1)
npx wrangler d1 execute DB --remote --command "DELETE FROM password_attempts WHERE account_key = '$KEY';"
```

## Keys and secrets

`JWT_SECRET`, `PRIVACY_MASTER_KEY`, `MFA_ENCRYPTION_KEY`, `MEDIA_SIGNING_KEYS`, `BEECH_PUBLISHABLE_KEY`, `BEECH_SECRET_KEY`, `PUBLIC_TIME_TRAP_SECRET`, `WEBHOOK_SECRET` and `SETUP_TOKEN` are described in [Configuration](/reference/configuration).
