# Auth Endpoints

## `POST /auth/setup`

Creates the first administrator. It works once: with any account in the database it answers `403 setup-already-done`.

Outside `ENV=development` the request must carry the deployment's `SETUP_TOKEN` secret in the `X-Setup-Token` header. The setup wizard sends it.

| Status | `type` | Meaning |
| :--- | :--- | :--- |
| `201` | | Account created |
| `403` | `setup-already-done` | An account already exists |
| `403` | `setup-token-invalid` | `X-Setup-Token` is missing or wrong |
| `503` | `setup-token-not-configured` | The `SETUP_TOKEN` secret is not set, so setup is closed |
| `422` | `validation-error` | A field of the payload was rejected |
| `429` | `too-many-requests` | Rate limited |

`GET /auth/setup` answers `{ needsSetup }`. While setup is pending, `environment.setupToken` says whether the token is `not-required`, `required` or `not-configured`.

---

## `POST /auth/login`

Authenticates a user and issues an access token + refresh token.

**Request**

```http
POST /auth/login
Content-Type: application/json

{
  "email": "admin@beech.local",
  "password": "password123"
}
```

**Validation rules:**
- Email must match `/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/` and be at most 254 characters.
- Password must be between 8 and 128 characters, and must not exceed 72 bytes when UTF-8 encoded (bcrypt constraint).

**Responses**

| Status | Condition | Body |
|---|---|---|
| `200` | Login successful | `{ "token": "eyJ...", "expiresIn": "15m" }` |
| `200` | Password correct and the account has an active second factor | `{ "mfaRequired": true, "challenge": "eyJ...", "expiresIn": "5m" }` |
| `400` | Malformed body / missing fields / validation failure | `{ "error": "Invalid request" }` |
| `401` | Wrong credentials or user not found | `{ "error": "Invalid credentials" }` |
| `429` | Rate limit or password attempt window exceeded, even with the right password | `{ "error": "Too many requests" }` (includes `Retry-After` header) |
| `500` | Internal error | `{ "error": "An error occurred" }` |

**Headers on a session 200:** `Set-Cookie: refresh_token=<uuid>; HttpOnly; SameSite=Strict; Max-Age=604800; Path=/auth; Secure`

**Challenge 200:** no cookie is set and no session exists. The challenge grants nothing by itself: it must be sent to [`POST /auth/mfa/verify`](#post-authmfaverify) with a fresh code within 5 minutes.

**Rate limiting:** a durable [password attempt window](/reference/security-stack#password-attempt-window) of 10 checks per normalized email per 15 minutes, shared by every Worker instance and by password re-checks in `/api/settings`. It counts unknown addresses too, and a correct password clears it. In front of it, per-isolate token buckets: an IP limiter (capacity 10, refill 0.2/s) and an account limiter by normalized email (capacity 5, refill 0.1/s).

---

## `POST /auth/mfa/verify`

Completes a sign-in for an account with an active second factor. **No authentication required.**

**Request**

```http
POST /auth/mfa/verify
Content-Type: application/json

{
  "challenge": "<challenge from POST /auth/login>",
  "code": "123456"
}
```

`code` is exactly 6 digits. `challenge` is a non-empty string of at most 1024 characters.

**Responses**

| Status | Condition | Body |
|---|---|---|
| `200` | Challenge and code valid | `{ "token": "eyJ...", "expiresIn": "15m" }` (same as a login session, with the `refresh_token` cookie) |
| `400` | Malformed body / code not 6 digits | `{ "error": "Invalid request" }` |
| `401` | Bad, tampered or expired challenge, inactive user, wrong code, or replayed code | `{ "error": "Invalid credentials" }` (never names the failing element) |
| `429` | Rate limit or attempt window exceeded | `{ "error": "Too many requests" }` (includes `Retry-After`). Restart from the password step. |
| `503` | `MFA_ENCRYPTION_KEY` missing or invalid | `{ "error": "Two-factor authentication is not available", "code": "mfa_unavailable" }` |

**Rate limiting:** an IP limiter (capacity 5, refill 0.05/s) and an account limiter by user id (capacity 5, refill 1/60 per second), both stricter than login. A durable window stored on the enrolment allows at most 5 code checks per account per 15 minutes across all Worker instances. A successful verification clears it. The challenge lives 5 minutes, so a `429` from the window means going back to the password step.

---

## `POST /auth/refresh`

Exchanges a valid refresh token cookie for a new access token and rotates the refresh token.

**Request:** No body required. The `refresh_token` cookie is sent automatically by the browser.

**Responses**

| Status | Condition | Body |
|---|---|---|
| `200` | Refresh successful | `{ "token": "eyJ...", "expiresIn": "15m" }` |
| `401` | Cookie missing | `{ "error": "Refresh token missing" }` |
| `401` | Token expired, revoked, or replay detected | `{ "error": "Invalid refresh token" }` |
| `401` | User account not found | `{ "error": "User not found" }` |
| `429` | Rate limit exceeded | `{ "error": "Too many requests" }` |

**Rate limiting:** Token Bucket with capacity 20, refill 0.5/s.

---

## `POST /auth/logout`

Revokes the refresh token in D1 and clears the cookie.

**Request:** No body. Sends cookie automatically.

**Responses**

| Status | Body |
|---|---|
| `200` | `{ "message": "Logged out" }` |

---

## `GET /auth/features`

Returns feature flags for the dashboard. Used to conditionally show UI elements such as the "forgot password" link. **No authentication required.**

**Response `200`**

```json
{ "passwordReset": true }
```

`passwordReset` is `true` when `EMAIL_PROVIDER` is set to `smtp` (local dev via Mailpit) or the `RESEND_API_KEY` secret is configured on the Worker. When `false`, password reset is disabled — the dashboard hides the link and both password-reset endpoints return `503`.

---

## `POST /auth/forgot-password`

Triggers a password reset email. **No authentication required.**

**Request**

```http
POST /auth/forgot-password
Content-Type: application/json

{ "email": "user@example.com", "locale": "it" }
```

**Behaviour:**
- If the email does not match any user, or matches a deactivated account, the response is still `200` and no token or email is issued — user existence and account status are never revealed.
- Any existing pending reset tokens for the same user are invalidated before issuing a new one.
- The reset token has a **30-minute TTL** and is stored as a SHA-256 hash in D1 (`password_reset_tokens`).
- Email delivery is sent via Resend (production) or Mailpit (local dev) using `sendPasswordResetEmail`. Token issuance and email delivery both run in a non-blocking `waitUntil` task, so a known and an unknown email answer with the same latency.
- The reset link is `${APP_URL}/admin/reset-password?token=<plaintext_token>`.
- The `locale` field selects the email language: `'en'` (default) or `'it'`. A regional tag such as `'it-IT'` is reduced to its base language, and any language without an email template (`es`, `de`, `fr`, …) falls back to `'en'`. See [Email module](/features/email-module#multilingual-support).
- Rate limited via Dual-Key Token Bucket: IP capacity 5 (refill 0.05/s) and Account capacity 3 (refill 0.02/s).

**Required environment variables:**

| Variable | Description |
|---|---|
| `EMAIL_PROVIDER` | `smtp` (dev/test via Mailpit) or `resend` (production). Defaults to `resend` if absent. |
| `RESEND_API_KEY` | Resend API key. Required when `EMAIL_PROVIDER=resend`. If absent (and not using SMTP), returns `503`. |
| `APP_URL` | Base URL of the dashboard / API. Used to construct the reset link. |
| `EMAIL_FROM` | *(Optional)* Sender address. Defaults to `Beech CMS <onboarding@resend.dev>`. |

**Responses**

| Status | Condition | Body |
|---|---|---|
| `200` | Always (email sent or email not found) | `{ "success": true }` |
| `400` | Body is not a JSON object, or `email` is missing, empty, or longer than 254 characters | `{ "error": "Invalid request" }` (or `"Invalid request body"`) |
| `429` | Rate limit exceeded | `{ "error": "Too many requests" }` |
| `503` | Neither SMTP nor Resend configured | `{ "error": "Service not available" }` |

---

## `POST /auth/reset-password`

Consumes a reset token and updates the user's password. **No authentication required.**

**Request**

```http
POST /auth/reset-password
Content-Type: application/json

{
  "token": "<plaintext_token_from_email_link>",
  "password": "new-secure-password",
  "mfaCode": "123456",
  "locale": "it"
}
```

`mfaCode` is required only when the account has an active second factor; it is ignored otherwise.

**Behaviour:**
- Looks up the SHA-256 digest of `token` in `password_reset_tokens`. Token must be unused (`used_at IS NULL`), not expired, and belong to an active account (`users.is_active = 1`).
- On success, performs three sequential operations:
  1. Marks the reset token as used (`passwordResetTokenRepository.markUsed`).
  2. Updates `users.password_hash` with a fresh bcrypt hash.
  3. Revokes all active refresh tokens for the user (`sessionRepository.revokeAllForUser`), terminating all active sessions.
- Clears the account's [password attempt window](/reference/security-stack#password-attempt-window), so a user locked out by someone else's wrong passwords can sign in at once with the new one.
- Dispatches a "password changed" security notification email via `waitUntil`.
- Password length must be 8–128 characters, and must not exceed 72 bytes UTF-8 encoded.
- Rate limited via Token Bucket: capacity 5, refill 0.1/s.

**Responses**

| Status | Condition | Body |
|---|---|---|
| `200` | Password updated successfully | `{ "success": true }` |
| `400` | Body is not a JSON object, invalid/expired/used token (or token of a deactivated account), or password out of range / > 72 bytes | `{ "error": "..." }` |
| `400` | Active second factor and `mfaCode` missing (token not consumed) | `{ "error": "Two-factor code required", "code": "mfa_required" }` |
| `400` | Active second factor and `mfaCode` wrong (token not consumed) | `{ "error": "Invalid two-factor code", "code": "mfa_invalid" }` |
| `429` | Rate limit or second-factor attempt window exceeded | `{ "error": "Too many requests" }` (includes `Retry-After`) |
| `503` | Neither SMTP nor Resend configured | `{ "error": "Service not available" }` |
| `503` | Active second factor and `MFA_ENCRYPTION_KEY` missing or invalid | `{ "error": "Two-factor authentication is not available", "code": "mfa_unavailable" }` |

**D1 table — `password_reset_tokens`:**

```sql
-- apps/api/migrations/0000_v040_base.sql
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id          TEXT    NOT NULL PRIMARY KEY,
    user_id     TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT    NOT NULL,
    expires_at  INTEGER NOT NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    used_at     INTEGER DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_prt_hash ON password_reset_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_prt_user ON password_reset_tokens(user_id);
```

## Account security (`/api/settings`)

These routes belong to the signed-in dashboard user and need a dashboard session: the access token carries a `sid` claim (the `refresh_tokens.id` of the session that minted it). Tokens without `sid` (OAuth, agent intents, tokens issued before the claim existed) get `403 session-required` where a session is needed.

**The confirmation window.** `POST /api/settings/reauth` opens a window of exactly 5 minutes (300 s) on the caller's session. It is fixed: using it never extends it, and only a new `reauth` moves it. It belongs to that session alone (another session of the same user never inherits it), it is closed by sign-out or revocation of that session, and it survives a token refresh. Confirming an enrolment and changing the password accept the window; disabling two-factor never does.

Every refused strong re-authentication answers `403`, `429` or `503`, never `401`: the dashboard replays a `401` after a refresh, which would verify a wrong code twice. Problem bodies are `{ type, title, status, detail }`.

| `type` | Status | Meaning |
|---|---|---|
| `invalid-credentials` | `403` | Wrong password or wrong two-factor code |
| `mfa-code-required` | `403` | The enrolment is active and `code` is missing |
| `reauth-required` | `403` | No open confirmation window |
| `session-required` | `403` | The token carries no active session |
| `rate-limited` | `429` | Too many attempts, including a full [password attempt window](/reference/security-stack#password-attempt-window), which sign-in shares (includes `Retry-After`) |
| `mfa-unavailable` | `503` | `MFA_ENCRYPTION_KEY` is missing or the stored secret cannot be read |
| `mfa-not-configured` | `503` | `MFA_ENCRYPTION_KEY` is missing (enrolment cannot start) |
| `mfa-already-active` | `409` | An active enrolment exists |
| `mfa-no-pending-enrolment` | `409` | There is nothing to confirm |
| `mfa-not-enrolled` | `404` | There is no enrolment to remove |
| `mfa-invalid-code` | `400` | The confirming code is wrong |

### `POST /api/settings/reauth`

Strong re-authentication: the password, plus a fresh TOTP `code` when the account's second factor is active.

**Request body:** `{ "password": "...", "code": "123456" }`. `code` is optional and six digits.

| Status | Condition | Body |
|---|---|---|
| `200` | Window opened | `{ "expiresIn": 300 }` |
| `403` | `session-required`, `invalid-credentials`, `mfa-code-required` | problem |
| `429` | `rate-limited` | problem |
| `503` | `mfa-unavailable` | problem |

### `GET /api/settings/mfa`

Answers `200 { "status": "none" | "pending" | "active" }`. Never returns secret material.

### `POST /api/settings/mfa/enrolment`

Starts, or restarts, a pending enrolment. Not gated by the window: a pending secret grants nothing. The secret appears only in this response, with `Cache-Control: no-store`.

| Status | Condition | Body |
|---|---|---|
| `200` | Enrolment started | `{ "secret": "...", "otpauthUri": "otpauth://totp/..." }` |
| `409` | `mfa-already-active` | problem |
| `503` | `mfa-not-configured` | problem |

### `POST /api/settings/mfa/enrolment/confirm`

Activates the pending enrolment with its first code. **Requires an open confirmation window.** Activation revokes every other session of the user and keeps the current one.

**Request body:** `{ "code": "123456" }`.

| Status | Condition | Body |
|---|---|---|
| `200` | Activated | `{ "status": "active" }` |
| `400` | `mfa-invalid-code` | problem |
| `403` | `reauth-required` | problem |
| `409` | `mfa-no-pending-enrolment` | problem |
| `503` | `mfa-not-configured`, `mfa-unavailable` | problem |

### `POST /api/settings/mfa/disable`

Removes a pending or active enrolment. **Never accepts the window:** it always needs the password, plus `code` when the enrolment is active. Disabling an active enrolment revokes every other session of the user and keeps the current one.

**Request body:** `{ "password": "...", "code": "123456" }`.

| Status | Condition | Body |
|---|---|---|
| `200` | Removed | `{ "status": "none" }` |
| `403` | `invalid-credentials`, `mfa-code-required` | problem |
| `404` | `mfa-not-enrolled` | problem |
| `429` | `rate-limited` | problem |
| `503` | `mfa-unavailable` | problem |

### `PUT /api/settings/password`

Inside an open confirmation window the body is `{ "newPassword": "..." }` and `currentPassword` is ignored. Without one, the caller re-authenticates inline: `{ "currentPassword": "...", "mfaCode": "123456", "newPassword": "..." }`, where `mfaCode` is required only for an active enrolment.

- A missing `currentPassword` answers `400 { "error": "Both currentPassword and newPassword are required" }`.
- **Changed contract:** a wrong current password answers `403` with `type: "invalid-credentials"`. It was `401`.
- A missing code answers `403 mfa-code-required`; a wrong code `403 invalid-credentials`.
- The change revokes every other session of the user and **keeps the current one**. A token without `sid` keeps none.
