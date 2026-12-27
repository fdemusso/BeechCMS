---
title: Configuration
description: Every variable, secret and binding the BeechCMS API reads, with its default and effect.
type: reference
---

# Configuration

The API reads its configuration from the Worker environment. A variable is plain text in the `vars` block of `wrangler.jsonc`. A secret lives in `.dev.vars` locally and is set with `npx wrangler secret put <NAME>` in production. A binding connects the Worker to a Cloudflare resource and is declared in `wrangler.jsonc`.

## What a new project has

`npx @beechcms/cms` writes these values.

| Where | Names |
| :--- | :--- |
| `wrangler.jsonc` bindings | `DB`, `MEDIA_BUCKET`, `ASSETS`, `QUEUE` |
| `wrangler.jsonc` `vars` | `ENV`, `CORS_ORIGINS`, `BEECH_PUBLISHABLE_KEY`, and `APP_URL` if you entered an address |
| `.dev.vars` | `JWT_SECRET`, `BEECH_SECRET_KEY`, `PUBLIC_TIME_TRAP_SECRET`, `PRIVACY_MASTER_KEY`, `MFA_ENCRYPTION_KEY`, and the four `R2_*` credentials if you entered them |

The five secrets in `.dev.vars` are the ones to set again in production. See [Deploy a project](/build/deploy).

## Core

| Name | Kind | Default | Effect |
| :--- | :--- | :--- | :--- |
| `DB` | D1 binding | required | Content, content types, accounts and logs. |
| `ASSETS` | Assets binding | none | Serves the Dashboard. Without it `/admin` answers `503` with `Dashboard not configured. Set up the ASSETS binding in wrangler.toml pointing to node_modules/@beechcms/api/assets/dashboard`. |
| `ENV` | Variable | unset. `development` in a new project; `npm run deploy` sets `production` | See [What `ENV` changes](#what-env-changes). |
| `APP_URL` | Variable | unset | Public origin of the installation. Used in password reset links, invitation links, the OAuth consent redirect and the QStash callback. When unset, reset and invitation links use the origin of the request and consent opens there. |
| `CORS_ORIGINS` | Variable | `http://localhost:5173`; empty in a new project | Comma-separated origins that browsers may call the API from. The API's own origin is always allowed, and so is any `localhost` or `127.0.0.1` port while `ENV` is not `production`. |
| `DATE_FORMAT` | Variable | `DD-MM-YYYY` | Date format returned by the settings endpoint. |

When `wrangler.jsonc` sets `APP_URL`, add `APP_URL=http://localhost:8789` to `.dev.vars` so that links on your machine open your local project.

### What `ENV` changes

| Behaviour | `development` | `production` |
| :--- | :--- | :--- |
| First administrator | No setup token needed | `SETUP_TOKEN` required |
| `BEECH_SECRET_KEY=beech_sk_dev` | Accepted | Refused with `403` |
| Upload through the Worker (`POST /api/upload`) | Allowed | `501 presigned_urls_required` |
| Any `localhost` origin in CORS | Allowed | Not allowed |
| Raw messages in `500` responses | Shown (also with `test`) | Hidden |
| `DISABLE_RATE_LIMITS=true` | Honoured | Ignored |

Any value other than `development` requires the setup token and refuses `beech_sk_dev`.

## Sign-in and protection

| Name | Kind | Default | Effect |
| :--- | :--- | :--- | :--- |
| `JWT_SECRET` | Secret | required | Signs sign-in tokens, at least 32 bytes. Also the source of the default media signing key. |
| `JWT_ISSUER` | Variable | unset | When set, tokens carry it as `iss` and are checked against it. |
| `JWT_AUDIENCE` | Variable | unset | Same, for `aud`. |
| `SETUP_TOKEN` | Secret | unset | Asked by the setup wizard outside `ENV=development`. Unset, the first administrator cannot be created (`503 setup-token-not-configured`). |
| `PRIVACY_MASTER_KEY` | Secret, 64 hex characters | unset | Encrypts and hashes [protected fields](/build/field-policies#master-key-provisioning) and encrypts automation webhook headers. Without it, writing a protected field fails and saving webhook headers answers `503 privacy-not-configured`. |
| `MFA_ENCRYPTION_KEY` | Secret, 64 hex characters | unset | Encrypts [two-factor](/manage/two-factor-authentication) secrets. Without it, setup of two-factor answers `503 mfa-not-configured` and users who already enrolled cannot sign in. |

## Public API and forms

| Name | Kind | Default | Effect |
| :--- | :--- | :--- | :--- |
| `BEECH_PUBLISHABLE_KEY` | Variable | unset. `beech_pk_dev` in a new project | Read-only key of the [Public API](/reference/public-api). Safe in a browser. |
| `BEECH_SECRET_KEY` | Secret | unset | Reads and writes. Server side only. |
| `PUBLIC_TIME_TRAP_SECRET` | Secret | unset | Signs the anti-bot token of anonymous form submissions. Unset, the token endpoint and anonymous submissions answer `503 time-trap-not-configured`. |
| `ALLOWED_ORIGINS` | Variable | unset | Comma-separated origins. A submission to `POST /api/v1/public/:seed/add` whose `Origin` or `Referer` is not listed answers `403 forbidden-origin`. A request with neither header passes. |
| `PUBLIC_PUBLISHED_ONLY` | Variable | on | Public reads return published entries only. Only `false` turns this off. |
| `PUBLIC_READ_MAX_AGE` | Variable, seconds | unset | Unset, public reads send `public, max-age=0, must-revalidate`. Accepts 1 to 86400. |
| `PUBLIC_IDEMPOTENCY_TTL_SECONDS` | Variable, seconds | `86400`, minimum `60` | How long an `Idempotency-Key` of a public submission is remembered. |
| `VIRUSTOTAL_API_KEY` | Secret | unset | Looks up the hash of public form attachments at VirusTotal. |

## Files and media

| Name | Kind | Default | Effect |
| :--- | :--- | :--- | :--- |
| `MEDIA_BUCKET` | R2 binding | none | Stores files. Enough for local development. |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_BUCKET_NAME` | Secrets | unset | S3 credentials of the bucket. With all four set the API uses them instead of the binding and the browser uploads straight to R2. Required for uploads in production. |
| `MAX_UPLOAD_BYTES` | Variable | 50 MiB, maximum 500 MiB | Largest accepted file. |
| `MEDIA_BASE_URL` | Variable | origin of the request | Origin used in file URLs. |
| `MEDIA_CDN_URL` | Variable | unset | CDN origin for file URLs, as `<value>/api/media/<key>`. The CDN must forward to the Worker. |
| `CF_ZONE_ID` | Variable | unset | With `CF_API_TOKEN`, purges Cloudflare's cache when a file stops being public or is deleted. Needs `MEDIA_CDN_URL` or `MEDIA_BASE_URL`, otherwise nothing is purged. |
| `CF_API_TOKEN` | Secret | unset | API token with the **Zone > Cache Purge > Purge** permission. |
| `MEDIA_SIGNING_KEYS` | Secret | one key, `default`, derived from `JWT_SECRET` | Up to three `id:secret` entries, secrets of at least 16 characters. The first signs links to private files and all verify, so put a new key first and remove the old one 24 hours and 15 minutes later, when its links have expired. See [Media Engine](/reference/media-engine). |
| `IMAGES` | Images binding | none | Resizes images. Without it the original is served with the header `X-Beech-Media-Transform: passthrough-unsupported`. |
| `MEDIA_PRESETS` | Variable, JSON | built-in presets | Merged over the built-in presets. `null` removes one. |
| `MEDIA_MAX_DIMENSION` | Variable, pixels | `5120`, maximum `8192` | Largest side of a resized image. |

## Email

| Name | Kind | Default | Effect |
| :--- | :--- | :--- | :--- |
| `RESEND_API_KEY` | Secret | unset | Sends through Resend. |
| `EMAIL_FROM` | Variable | `Beech CMS <onboarding@resend.dev>` | Sender. |
| `EMAIL_PROVIDER` | Variable | unset (Resend) | `smtp` sends to a local [Mailpit](/build/configure-email#test-on-your-machine) instead. It is for testing, not for SMTP servers. |
| `SMTP_HOST`, `SMTP_PORT` | Variables | port `8025` | Host and HTTP API port of Mailpit. |
| `EMAIL_API_KEY` | Secret | unset | Used by the automation email action in place of `RESEND_API_KEY`. Password reset and invitation emails ignore it. |

See [Configure email](/build/configure-email).

## Import and export

| Name | Kind | Default | Effect |
| :--- | :--- | :--- | :--- |
| `EXPORT_MAX_ROWS` | Variable | `50000` | Largest number of rows in one export. |
| `IMPORT_MAX_BYTES` | Variable | 50 MiB | Largest import file. |
| `IMPORT_CHUNK_ROWS` | Variable | `500` | Rows per background chunk. |

## Background jobs, webhooks and notifications

The Worker also needs the cron trigger `* * * * *`, which runs scheduled automations and the periodic clean-up. A new project has both the trigger and the `QUEUE` binding in `wrangler.jsonc`.

| Name | Kind | Default | Effect |
| :--- | :--- | :--- | :--- |
| `QUEUE` | Queue binding | none | Background jobs. Without it they run in the background of the request that enqueued them. |
| `WEBHOOK_SECRET` | Secret | unset | Signs automation webhooks. Unset, they are sent unsigned and a warning is logged. |
| `QSTASH_TOKEN` | Secret | unset | Delivers notifications through Upstash QStash. |
| `QSTASH_URL` | Variable | `https://qstash.upstash.io` | QStash address. |
| `QSTASH_CALLBACK_URL` | Variable | `APP_URL` | Origin QStash calls back, at `/api/webhooks/qstash`. |
| `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Secrets | unset | Verify the callback. Without both it answers `500`. |

The type also declares `WEBHOOK_TESTER_URL`, which the API does not read.

## Semantic search

| Name | Kind | Effect |
| :--- | :--- | :--- |
| `AI` | Workers AI binding | Creates embeddings. |
| `SEARCH_R2` | R2 binding | Stores the search index. |

A new project has neither, so it builds no semantic index. See [Add search to your site](/build/add-search#hybrid-search).

## Rate limiting

Limits work without any binding, counted in memory by each Worker instance. A Cloudflare `ratelimits` binding replaces the in-memory counter of its route.

| Binding | Route group | In-memory burst | Refill |
| :--- | :--- | :--- | :--- |
| `LOGIN_RATE_LIMITER` | Sign-in, per IP | 10 | 1 every 5 s |
| `REFRESH_RATE_LIMITER` | Token refresh | 20 | 1 every 2 s |
| `FORGOT_PASSWORD_RATE_LIMITER` | Forgot password | 5 | 1 every 20 s |
| `RESET_PASSWORD_RATE_LIMITER` | Reset password | 5 | 1 every 10 s |
| `SETUP_RATE_LIMITER` | First-run setup | 5 | 1 every 10 s |
| `PUBLIC_READ_RATE_LIMITER` | Public reads | 60 | 1 per second |
| `PUBLIC_WRITE_RATE_LIMITER` | Public writes | 10 | 1 every 5 s |

`DISABLE_RATE_LIMITS=true` turns the limits off for testing, and only with `ENV=development`.

A binding is declared like this, with the period in seconds:

```jsonc
"ratelimits": [
  { "name": "LOGIN_RATE_LIMITER", "namespace_id": "1001", "simple": { "limit": 5, "period": 60 } }
]
```
