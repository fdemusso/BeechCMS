---
title: Configure email
description: Turn on the emails of your BeechCMS project with Resend, and test them on your machine with Mailpit.
type: how-to
---

# Configure email

> [!NOTE]
> Resend is the only email service built into BeechCMS. To use another one, write its connection in your project: [`EmailProvider`](/api/@beechcms/core/interfaces/EmailProvider) has a complete example.

Connect your project to [Resend](https://resend.com/), the service BeechCMS sends its emails through. Until you do, these features are off:

- **Changing the email of an account.** The new address counts only after it is confirmed from a link sent to it.
- **Resetting a forgotten password** from the sign-in page.
- **[Security notices](/features/email-module#security-notices)** about passwords, two-factor authentication and paused sign-ins. The events still appear in **Recent activity**.
- **Invitation emails.** In **Settings** → **Users & roles**, use **Copy invite link** and send the link yourself.
- **Send email** in automations.

You need a [deployed project](/build/deploy), a Resend account and a domain whose DNS records you can edit. To try the emails without any of these, [test on your machine](#test-on-your-machine).

## Verify your domain in Resend

1. In Resend, open **Domains** and select **Add Domain**.
2. Enter a subdomain you use only for email, for example `mail.example.com`.
3. Add the DNS records Resend shows. If Cloudflare manages your DNS, select **Sign in to Cloudflare** and Resend adds them for you.
4. Wait until Resend marks the domain as verified. It often takes 15 minutes, and can take up to 72 hours.

Resend refuses messages whose sender is not on a verified domain. If you verified `mail.example.com`, send from `noreply@mail.example.com`, not from `noreply@example.com`.

## Create an API key

1. In Resend, open **API Keys** and select **Create API Key**.
2. Choose **Sending access** and your domain. BeechCMS only sends, so it needs nothing more.
3. Copy the key. Resend shows it once.

## Connect BeechCMS

1. From your project folder, store the key as a secret of the Worker and paste it when Wrangler asks:

   ```bash
   npx wrangler secret put RESEND_API_KEY
   ```

2. In `wrangler.jsonc`, add the sender and the public address of your project to `vars`. Keep the entries that are already there:

   ```jsonc
   "vars": {
     "EMAIL_FROM": "Example <noreply@mail.example.com>",
     "APP_URL": "https://cms.example.com"
   }
   ```

   The links in the emails start with `APP_URL`.

3. Deploy:

   ```bash
   npx beech deploy
   ```

Without `EMAIL_FROM` the sender is `Beech CMS <onboarding@resend.dev>`, the test address of Resend. It delivers only to the address of your Resend account, so the other users of the project receive nothing.

Do not set `EMAIL_PROVIDER` in production: it is for [Mailpit](#test-on-your-machine).

## Check it

1. Open **Settings** → **My account**. Under **Change email**, the notice about the email service is gone.
2. Sign out, choose **Forgot your password?** and enter your address. The link you receive lasts 30 minutes.

The page reports success whether or not the message left. If nothing arrives, look in the spam folder, then in the list of sent emails in Resend. If the message is not there either, read the logs of the Worker while you ask for another link:

```bash
npx wrangler tail
```

Every email that could not be sent leaves one line, with the reason and the number of attempts but no address:

| The line starts with | Email |
|---|---|
| `[password-reset] Failed to send` | password reset link |
| `[rbac-invitations] Failed to send` | invitation |
| `[email-change] Failed to send` | confirmation link for a new email |
| `[security-notice] Failed to send` | security notice |
| `[automations] action failed`, `[cron] batch action failed` | **Send email** in an automation |

With Resend, the reason holds the HTTP status and the [name of the error](https://resend.com/docs/api-reference/errors):

- `401`: the key is wrong or was deleted.
- `403`: often the sender. Check that `EMAIL_FROM` is on the domain you verified.
- `429` with `daily_quota_exceeded` or `monthly_quota_exceeded`: your Resend plan has no emails left.

BeechCMS [tries again by itself](/features/email-module#when-sending-fails) only when the failure is temporary.

## Test on your machine

[Mailpit](https://mailpit.axllent.org/) catches the emails of your local project and shows them in the browser. It needs Docker or a [local install](https://mailpit.axllent.org/docs/install/). With Docker:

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
