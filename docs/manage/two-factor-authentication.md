---
title: Turn on two-factor authentication
description: Protect your account with a code from an authenticator app, and recover access if you lose it.
type: how-to
---

# Turn on two-factor authentication

With two-factor authentication on, your password alone is not enough: you also enter a code from an authenticator app such as Google Authenticator, 1Password or Authy. It is optional and each person turns it on for their own account. It protects Dashboard sign-in, not the keys your website uses.

> [!WARNING]
> There are no recovery codes. If you lose your authenticator, only the person who runs your site can restore access.

## Turn it on

1. Open **Settings**, **My account**, **Two-factor authentication**, and click **Set up**.
2. If asked, confirm your password.
3. Scan the QR code with your app, or copy the **Setup key**, or use **Open in an authenticator app on this device**.
4. Enter the six-digit **Code from the app** and click **Activate**.

Your other sessions are signed out. The setup key is shown only once. If you close the dialog, click **Set up** again for a new one.

<Shot name="two-factor" alt="The setup dialog with the QR code and the code field" />

## Sign in with a code

After your password, enter the code and click **Verify**.

- A code changes every 30 seconds and works once. If you just used one, wait for the next.
- If the code is refused, try again or click **Start over**.
- After too many attempts, wait and sign in again from the password.

If your site can send email, you get a message when two-factor authentication is turned on or off, and when too many wrong codes pause your sign-in.

To [reset a forgotten password](/manage/content-editor#sign-in), you also need a current code.

## Turn it off

In the same section, click **Turn off** and enter your password and a current code. Your other sessions are signed out. To move to a new phone, turn it off and set it up again.

## Recover access (for whoever runs the site)

These steps need terminal access to the project and its database. Before you start, confirm the request comes from the account owner through a channel other than their email.

### Lost authenticator

Run this in the project folder, with the person's email:

```bash
npx wrangler d1 execute DB --remote --command "DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('user@example.com'));"
```

For a local database, use `--local` instead of `--remote`. The person then signs in with the password alone and should set up two-factor authentication again immediately.

### Attempt limits and the lockout trade-off

Five code checks are allowed per account in 15 minutes. Someone who knows the password can use them up and block the real user. **Too many wrong two-factor codes: sign-in paused**, or repeated **Wrong two-factor code** entries, in **Recent activity** from an unknown source mean the password is known. Clear the block, keeping two-factor authentication on:

```bash
npx wrangler d1 execute DB --remote --command "UPDATE user_mfa SET attempt_count = 0, attempt_window_started_at = NULL WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('user@example.com'));"
```

The person then signs in and changes the password at once.

### The encryption key

The server encrypts authenticator secrets with `MFA_ENCRYPTION_KEY`. `npx beech init` fills it in locally when it is missing. In production, set it with `npx wrangler secret put MFA_ENCRYPTION_KEY`. If setup says two-factor authentication is not configured, the key is missing. Never change a key once someone uses two-factor authentication.

### Lost or changed key

If the key is lost or changed, everyone with two-factor authentication sees it as unavailable.

1. Generate a value with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and set it with `npx wrangler secret put MFA_ENCRYPTION_KEY`.
2. Delete every enrolment:

   ```bash
   npx wrangler d1 execute DB --remote --command "DELETE FROM user_mfa;"
   ```

3. Ask everyone to set up two-factor authentication again.

## Related pages

- [Manage your account and preferences](/manage/account)
- [Environments](/manage/environments)
- [Account security API](/reference/auth-endpoints#account-security-api-settings), for developers
