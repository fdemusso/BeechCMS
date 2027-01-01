---
title: Auth endpoints
description: Routes for first setup, sign-in, two-factor authentication, sessions, password reset and re-authentication.
type: reference
---

# Auth endpoints

These routes create the first account, sign users in and protect sensitive account changes.

The `/auth` routes need no access token. Their errors are `{ "error": "..." }`, except setup, which answers with [problem details](/reference/error-model). Invitation routes are in the [RBAC API](/reference/rbac-api#accept-an-invitation), and OAuth in the [OAuth API](/reference/oauth-api).

## `GET /auth/setup` {#get-auth-setup}

Answers `{ "needsSetup": false }` once an account exists. Before that it also describes the environment:

```json
{
  "needsSetup": true,
  "environment": { "isDeveloper": false, "setupToken": "required", "services": { "mail": false, "qstash": false } }
}
```

`setupToken` is `not-required`, `required` or `not-configured`.

## `POST /auth/setup` {#post-auth-setup}

Creates the first administrator, with the `SuperAdmin` role on `*`. Outside `ENV=development` the request needs the `SETUP_TOKEN` secret in the `X-Setup-Token` header.

```json
{
  "email": "admin@example.com",
  "password": "a-long-password",
  "name": "Ada",
  "surname": "Lovelace",
  "settings": { "language": "en", "timezone": "Europe/Rome", "currency": "EUR" },
  "track": "normal",
  "company": { "name": "Example", "website": "https://example.com", "abbreviation": "EX" }
}
```

| Field | Rule |
| --- | --- |
| `email` | Required, a valid address |
| `password` | 8 to 128 characters, at most 72 bytes in UTF-8 |
| `name`, `surname` | Optional |
| `settings` | Required. `language` is `en` or `it`, `timezone` and `currency` are non-empty |
| `track` | `developer` or `normal` |
| `company` | Required when `track` is `normal`: `name` and a `website` URL, `abbreviation` optional |
| `loadDemoData` | `true` with `track: "developer"` creates the demo Seeds and entries |

Response `201`: `{ "success": true }`.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `bad-request` | The body is not JSON |
| `403` | `setup-already-done` | An account exists |
| `403` | `setup-token-invalid` | Missing or wrong `X-Setup-Token` |
| `422` | `validation-error` | A field is invalid |
| `429` | `too-many-requests` | Rate limited |
| `500` | `rbac-not-provisioned` | The system roles are missing |
| `503` | `setup-token-not-configured` | The `SETUP_TOKEN` secret is not set |

## `POST /auth/login` {#post-auth-login}

```json
{ "email": "admin@example.com", "password": "a-long-password" }
```

The password has 8 to 128 characters and at most 72 bytes in UTF-8.

| Status | Body |
| --- | --- |
| `200` | `{ "token": "...", "expiresIn": "15m" }` |
| `200` | With two-factor active: `{ "mfaRequired": true, "challenge": "...", "expiresIn": "5m" }` |
| `400` | `{ "error": "Invalid request" }` |
| `401` | `{ "error": "Invalid credentials" }`, also for unknown and deactivated accounts |
| `429` | `{ "error": "Too many requests" }`, with `Retry-After` |
| `500` | `{ "error": "An error occurred" }` |

A session response sets the `refresh_token` cookie: `HttpOnly`, `SameSite=Strict`, `Path=/auth`, 7 days, and `Secure` over HTTPS. A challenge sets no cookie: send it to [`POST /auth/mfa/verify`](#post-auth-mfa-verify).

Besides per-IP and per-account rate limits, a [password attempt window](/reference/security-stack#password-attempt-window) allows 10 checks per email in 15 minutes across all Worker instances.

## `POST /auth/mfa/verify` {#post-auth-mfa-verify}

```json
{ "challenge": "<challenge from login>", "code": "123456" }
```

`code` has 6 digits.

| Status | Body |
| --- | --- |
| `200` | As a login session, with the cookie |
| `400` | `{ "error": "Invalid request" }` |
| `401` | `{ "error": "Invalid credentials" }` for a bad or expired challenge, a wrong or reused code, or an inactive user |
| `429` | `{ "error": "Too many requests" }`, with `Retry-After`. Start again from the password |
| `503` | `{ "error": "Two-factor authentication is not available", "code": "mfa_unavailable" }` |

At most 5 code checks per account in 15 minutes are accepted.

## `POST /auth/refresh` {#post-auth-refresh}

Takes no body. Reads the `refresh_token` cookie, replaces it and returns `200 { "token": "...", "expiresIn": "15m" }`.

| Status | `error` |
| --- | --- |
| `401` | `Refresh token missing` |
| `401` | `Invalid refresh token`: expired, revoked, reused or inactive account |
| `401` | `User not found` |
| `429` | `Too many requests` |

## `POST /auth/logout` {#post-auth-logout}

Revokes the session of the cookie, clears it and answers `200 { "message": "Logged out" }`.

## `GET /auth/features` {#get-auth-features}

```json
{ "passwordReset": true }
```

`passwordReset` is `true` when `EMAIL_PROVIDER` is `smtp` with an `SMTP_HOST`, or when `EMAIL_API_KEY` or `RESEND_API_KEY` is set. Otherwise both password reset routes answer `503`. See [Configuration](/reference/configuration).

## `POST /auth/forgot-password` {#post-auth-forgot-password}

```json
{ "email": "user@example.com", "locale": "en" }
```

Emails a link to `<APP_URL>/admin/reset-password?token=…` that lasts 30 minutes and cancels earlier ones. `locale` is `en`, `it`, `es`, `de` or `fr`, and a regional tag is reduced to its language. Any other value falls back to `en`.

| Status | Body |
| --- | --- |
| `200` | `{ "success": true }`, also when no active account has this email |
| `400` | `{ "error": "Invalid request" }` or `"Invalid request body"` |
| `429` | `{ "error": "Too many requests" }` |
| `503` | `{ "error": "Service not available" }` |

## `POST /auth/reset-password` {#post-auth-reset-password}

```json
{ "token": "<token from the link>", "password": "a-new-password", "mfaCode": "123456", "locale": "en" }
```

`mfaCode` is needed only with two-factor active. Success changes the password, signs out every session, clears the password attempt window and emails a [security notice](/features/email-module#security-notices). The notice uses `locale` only when the account has no stored language.

| Status | Body |
| --- | --- |
| `200` | `{ "success": true }` |
| `400` | `{ "error": "..." }` for a bad, expired or used token, or an invalid password |
| `400` | `code: "mfa_required"` or `"mfa_invalid"`. The token stays usable |
| `429` | `{ "error": "Too many requests" }`, with `Retry-After` |
| `503` | `{ "error": "Service not available" }`, or `code: "mfa_unavailable"` |

## Account security (`/api/settings`) {#account-security-api-settings}

These routes need a Dashboard access token, which identifies its session. OAuth tokens get `403 session-required` where a session is needed. The other account routes are in the [Account and settings API](/reference/account-api).

`POST /api/settings/reauth` opens a confirmation window of 5 minutes on the current session. The window is not extended by use, ends at sign-out and survives a token refresh. Confirming a two-factor enrolment, changing the password and requesting a new email accept it. Disabling two-factor does not.

A failed re-authentication answers `403`, `429` or `503`, never `401`. Bodies are `{ type, title, status, detail }`:

| `type` | Status | Meaning |
| --- | --- | --- |
| `invalid-credentials` | `403` | Wrong password or code |
| `mfa-code-required` | `403` | Two-factor is active and `code` is missing |
| `reauth-required` | `403` | No open window, and no password where the route accepts one |
| `session-required` | `403` | No active session |
| `rate-limited` | `429` | Too many attempts, with `Retry-After` |
| `mfa-unavailable` | `503` | The stored secret cannot be read, or `MFA_ENCRYPTION_KEY` is missing |
| `mfa-not-configured` | `503` | `MFA_ENCRYPTION_KEY` is missing |
| `mfa-already-active` | `409` | Already enrolled |
| `mfa-no-pending-enrolment` | `409` | Nothing to confirm |
| `mfa-not-enrolled` | `404` | Nothing to remove |
| `mfa-invalid-code` | `400` | Wrong confirmation code |

### `POST /api/settings/reauth` {#post-api-settings-reauth}

Body: `{ "password": "...", "code": "123456" }`. `code` is needed with two-factor active. Response `200`: `{ "expiresIn": 300 }`. Errors: `session-required`, `invalid-credentials`, `mfa-code-required`, `rate-limited`, `mfa-unavailable`.

### `GET /api/settings/mfa` {#get-api-settings-mfa}

Response `200`: `{ "status": "none" | "pending" | "active" }`.

### `POST /api/settings/mfa/enrolment` {#post-api-settings-mfa-enrolment}

Starts or restarts an enrolment. Response `200`, with `Cache-Control: no-store`: `{ "secret": "...", "otpauthUri": "otpauth://totp/..." }`. The secret is shown only here. Errors: `mfa-already-active`, `mfa-not-configured`.

### `POST /api/settings/mfa/enrolment/confirm` {#post-api-settings-mfa-enrolment-confirm}

Needs an open window. Body: `{ "code": "123456" }`. Response `200`: `{ "status": "active" }`, and every other session is signed out. Errors: `reauth-required`, `mfa-invalid-code`, `mfa-no-pending-enrolment`, `mfa-not-configured`, `mfa-unavailable`.

### `POST /api/settings/mfa/disable` {#post-api-settings-mfa-disable}

Body: `{ "password": "...", "code": "123456" }`. Response `200`: `{ "status": "none" }`. Removing an active enrolment signs out every other session. Errors: `invalid-credentials`, `mfa-code-required`, `mfa-not-enrolled`, `rate-limited`, `mfa-unavailable`.

### `PUT /api/settings/password` {#put-api-settings-password}

See [Password](/reference/account-api#password).
