---
title: Configure email
description: Set up the emails for password reset, invitations and automations, locally and in production.
type: how-to
---

# Configure email

BeechCMS sends email for password reset, for invitations and for the email action of automations. In production it sends through [Resend](https://resend.com/). On your machine it can hand the messages to Mailpit, which catches them.

Without a provider, the reset routes answer `503` and invitations are not emailed. You can still send an invitation by hand: in **Settings** → **Users & roles**, use **Copy invite link**.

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
APP_URL=http://localhost:8789
```

`APP_URL` makes the links in the messages point at your local project.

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

   Keep the other entries of `vars`. Without `EMAIL_FROM` the sender is `Beech CMS <onboarding@resend.dev>`.

4. Deploy:

   ```bash
   npx beech deploy
   ```

Do not set `EMAIL_PROVIDER` in production.

Use `RESEND_API_KEY`, not `EMAIL_API_KEY`. The second is read only by the automation email action, and password reset and invitations ignore it, even though the settings report email as configured.

## Check it

Request a password reset for your own account. The page reports success whether or not the message left, and a reset link lasts 30 minutes. Invitation and reset emails are written in English or Italian.

If nothing arrives, look in the list of sent emails in Resend. The Worker does not log send failures of reset and invitation emails in production.

An automation with a schedule trigger does not run in a project created with `npx @beechcms/cms`, so neither does its email.
