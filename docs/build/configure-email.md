---
title: Configure email
description: Set up the emails for password reset, email changes, security notices, invitations and automations, locally and in production.
type: how-to
---

# Configure email

BeechCMS sends email for password reset, to confirm a new account email, for [security notices](/features/email-module#security-notices), for invitations and for the email action of automations. In production it sends through [Resend](https://resend.com/). On your machine it can hand the messages to Mailpit, which catches them.

Without a provider, everyone can still sign in and change their password or two-factor authentication, but:

- Nobody is told by email when a password or two-factor authentication changes, or when sign-in is paused after too many wrong attempts. The events stay in **Recent activity**.
- The password reset routes answer `503`, and the sign-in page says why there is no reset link.
- Nobody can change the email of their account, because the new address cannot be confirmed. The route answers `503`, and the account page says why.
- Invitations are not emailed. In **Settings** → **Users & roles**, use **Copy invite link** and send the link yourself.
- **Send email** cannot be added to an automation.

## Test on your machine

Mailpit needs Docker or a [local install](https://mailpit.axllent.org/docs/install/). With Docker:

```bash
docker run -p 8025:8025 axllent/mailpit
```

Add these lines to `.dev.vars`:

```ini
EMAIL_PROVIDER=smtp
SMTP_HOST=localhost
SMTP_PORT=8025
```

If `wrangler.jsonc` sets `APP_URL`, also add `APP_URL=http://localhost:8789`, so that the links in the messages open your local project.

Restart `npm run dev`, choose **Forgot your password?** on the sign-in page and enter your address. The message appears at `http://localhost:8025`.

Despite its name, `EMAIL_PROVIDER=smtp` does not speak SMTP: it calls the HTTP API of Mailpit at `/api/v1/send`. You cannot point it at another mail server.

## Send in production

1. In Resend, verify your domain and create an API key.
2. Store the key:

   ```bash
   npx wrangler secret put RESEND_API_KEY
   ```

3. In `wrangler.jsonc`, set the sender and the public address of the project:

   ```jsonc
   "vars": {
     "EMAIL_FROM": "Example <noreply@example.com>",
     "APP_URL": "https://cms.example.com"
   }
   ```

   Keep the other entries of `vars`. Without `EMAIL_FROM` the sender is `Beech CMS <onboarding@resend.dev>`, the test address of Resend. It delivers only to your own address, so the other users of the project receive nothing.

4. Deploy:

   ```bash
   npx beech deploy
   ```

Do not set `EMAIL_PROVIDER` in production.

`EMAIL_API_KEY` works in place of `RESEND_API_KEY` and wins when both are set.

## Check it

Request a password reset for your own account. The page reports success whether or not the message left, and a reset link lasts 30 minutes.

If nothing arrives, look in the list of sent emails in Resend. The Worker logs a security notice that was not sent as `[security-notice] Failed to send`, and a confirmation link for a new email as `[email-change] Failed to send`. It does not log send failures of reset and invitation emails in production.
