---
title: Two-Factor Authentication (TOTP)
description: Turn on an authenticator-app second factor for the dashboard, sign in with a code, and restore access when a phone or the encryption key is lost.
---

# Two-Factor Authentication (TOTP)

---

## What it protects

- Two-factor is optional for every user. No role is forced to use it.
- Once it is on, a correct password alone never opens a session. The code is needed to sign in, to complete a password reset by email, and to turn two-factor off. Changing the password asks for it too.
- A pending setup (started, never activated) does nothing at sign-in.
- It covers the dashboard only. Public API keys (`BEECH_PUBLISHABLE_KEY` / `BEECH_SECRET_KEY`) are unaffected.
- Only authenticator apps are supported (TOTP: Google Authenticator, 1Password, Authy, any RFC 6238 app).

---

## Turn it on

1. Open Settings → **My account** → **Two-factor authentication** → **Set up**.
2. Scan the QR code, copy the **Setup key**, or use **Open in an authenticator app on this device**. The app shows the account under **BeechCMS**.
3. Enter the 6-digit code under **Code from the app**, then select **Activate**.

If you have not confirmed your password in the last 5 minutes, **Confirm it is you** asks for it first. Activation then continues.

- Activation signs out every other session and keeps this one.
- The QR code is drawn in the browser, so the key is never sent to a QR service.
- The setup key is shown only in this dialog and never again. Closing it discards the key. **Set up** again makes a new key and replaces the unconfirmed one.
- To move to a new phone, turn two-factor off and set it up again. Setup is refused while it is on.
- If the server has no encryption key, setup fails with "not configured on this server". See [The encryption key](#the-encryption-key).

---

## Sign in with a code

After the password, the **Two-factor code** step asks for the 6-digit code. Pasting a full code works.

- Codes change every 30 seconds. The code one step before or after is accepted too.
- Each code works once. If one was just used (for example a moment ago in another tab), wait for the next one.
- A wrong code, or a sign-in older than 5 minutes, shows the same message. Retry, or select **Start over**.
- "Too many attempts" means wait, then sign in again from the password. See [Attempt limits and the lockout trade-off](#attempt-limits-and-the-lockout-trade-off).

---

## Reset a forgotten password

The email link flow is unchanged. With two-factor on, the reset page also asks for a current code. A reset never gets around the second factor. Completing it signs out **all** sessions.

A user without the authenticator cannot reset either. See [Lost authenticator](#lost-authenticator).

---

## The 5-minute confirmation

**Confirm it is you** (the password, plus a code when two-factor is on) opens a window of exactly 5 minutes on the current session only.

- It is fixed. Using it does not extend it.
- It ends at sign-out or when the session is revoked. Another session never inherits it.
- The code used to open it is spent like any other. A second confirmation within the same 30 seconds needs the next code.
- In the dashboard it covers activating two-factor. The password form asks for the current password (and the code) every time.
- Turning two-factor off never uses it.

API callers: see [Account security](/reference/auth-endpoints#account-security-api-settings) for `POST /api/settings/reauth` and the endpoints that accept the window.

---

## Turn it off

**Turn off** always asks for the password and a current code, even right after a confirmation. It signs out every other session. It deletes the stored secret and its replay state.

---

## Security events

Security events are recorded in the activity log with the user, the client IP and, when known, the country, city and user agent. They never contain the code, the secret, the challenge or the key.

| Event | `action` | `entityType` | `details` |
| :--- | :--- | :--- | :--- |
| Wrong code at sign-in | `login_failed` | `auth` | `reason: "wrong-code"` |
| Wrong code at password reset or confirmation | `security_alert` | `auth` | `reason: "wrong-code"`, `op: "password-reset"` or `"reauth"` |
| Password reset completed with a code | `update` | `user` | `op: "password-reset"`, `mfa: true`, `sessionsRevoked: true` |
| Two-factor turned on | `update` | `user` | `op: "mfa-enabled"`, `sessionsRevoked: true` |
| Two-factor turned off | `update` | `user` | `op: "mfa-disabled"`, `sessionsRevoked: true` |

In the dashboard, these rows appear in **Recent activity** with labels such as "Wrong two-factor code" and "Two-factor authentication turned on". No email is sent for these events in this version.

---

## The encryption key

TOTP secrets are encrypted with `MFA_ENCRYPTION_KEY` (AES-GCM, ciphertext prefixed `v1:`, bound to the user id). The key is never stored in D1.

- `npx @beechcms/cms` writes the key to `.dev.vars`.
- `npx beech init` fills it in when it is missing and never overwrites it.
- `pnpm beech dev` does the same in the monorepo.
- Production uses `wrangler secret put`. See [Environments](/manage/environments) for the commands.

> **Warning:** Never change the key once a user has turned two-factor on. Every stored secret becomes unreadable. See [Lost or changed key](#lost-or-changed-key).

---

## Lost authenticator

This procedure is for the project developer, who has direct D1 access.

- Confirm that the request really comes from the account owner, through a channel other than the account's email. Email access plus the password reset is exactly what the second factor guards against.
- There is no in-product recovery and there are no recovery codes. One administrator cannot reset another administrator's second factor from the dashboard.

Delete the user's enrolment. This is the production command. Drop `--remote` for `--local`, and add `--env production` in the BeechCMS monorepo:

```bash
npx wrangler d1 execute DB --remote --command "DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('user@example.com'));"
```

The user then signs in with the password alone and should set up two-factor again right away. Deleting the row also clears the attempt window.

---

## Lost or changed key

Changing or losing `MFA_ENCRYPTION_KEY` makes every stored secret unreadable. Enrolled users then get "unavailable" at sign-in, at reset and at re-auth, and cannot turn two-factor off either, because turning it off checks a code. Users without two-factor are unaffected.

Rotation is not supported in this version. The `v1:` prefix only reserves the format. To recover:

1. Set a new key with `npx wrangler secret put MFA_ENCRYPTION_KEY`. Generate the value with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. Delete every enrolment. Use the same flag rules as in [Lost authenticator](#lost-authenticator):

   ```bash
   npx wrangler d1 execute DB --remote --command "DELETE FROM user_mfa;"
   ```

3. Tell the users to set up two-factor again.

Never do this to "rotate" a key that still works, because it removes everyone's second factor.

---

## Attempt limits and the lockout trade-off

- An IP limiter and an account limiter both apply, and both are stricter than login. The numbers are in [`POST /auth/mfa/verify`](/reference/auth-endpoints#post-auth-mfa-verify).
- A durable window allows 5 code checks per account per 15 minutes. Every Worker instance shares it, and so do sign-in, reset and confirmation. A success clears it.
- The password step before the code has its own durable window of 10 checks per 15 minutes, for every account with or without two-factor. See [Password attempt window](/reference/security-stack#password-attempt-window).

The trade-off: someone who knows the password cannot get in, but can keep the account in that window by sending wrong codes, and so block the real user's code step.

The signal is repeated "Wrong two-factor code" sign-in failures from an address the user does not recognise. It means the password is known to someone else. As the developer, clear the window (same flag rules as in [Lost authenticator](#lost-authenticator)):

```bash
npx wrangler d1 execute DB --remote --command "UPDATE user_mfa SET attempt_count = 0, attempt_window_started_at = NULL WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('user@example.com'));"
```

Unlike the lost-authenticator command, this one leaves the second factor in place. The user then signs in at once and changes the password in Settings → **My account**. This signs out the other sessions.

---

## Not in this version

- Mandatory two-factor by role
- Recovery codes
- Administrator reset of another user's second factor
- Trusted devices ("remember this browser")
- Other factors: SMS, email codes, passkeys, hardware keys
- Email alerts for security events
- Key rotation
