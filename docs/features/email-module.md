---
title: Email
description: Which messages BeechCMS sends, how delivery providers are chosen, and why a failed message rarely reaches the user.
type: explanation
---

# Email

BeechCMS sends four kinds of message: a password reset link, a notice that a password changed, an invitation, and whatever an automation's **Send email** action renders. To set up delivery, follow [Configure email](/build/configure-email).

## Providers

All four go through one small interface, `EmailProvider`, with a single `send` method. Two implementations ship:

| `EMAIL_PROVIDER` | Delivery |
|---|---|
| `resend` (default) | the Resend API |
| `smtp` | the HTTP API of Mailpit, for local development |

The name `smtp` is historical: it posts to Mailpit over HTTP and is not a general SMTP client. Another provider means changing the API source, so a project built from the published packages uses Resend in production.

## Why sending never blocks

Email is sent after the response. A password reset request takes the same path whether or not the account exists, so the answer does not reveal who is registered.

The cost is that the user never sees a delivery error. An invitation is still created when no provider is configured, and the Dashboard gives you the link to pass on yourself. Failed messages are not retried.

## Links point at `APP_URL`

Reset and invitation links are built as `APP_URL` followed by `/admin/...`. Set `APP_URL` to the origin of your Worker, without `/admin`. When it is unset, the Worker uses the origin of the request.

A project created with `npx @beechcms/cms` sets `APP_URL` to `http://localhost:5173` unless you gave another address, so check it before you deploy.

## Multilingual support

The templates exist in English and Italian. The Dashboard sends the user's interface language, a regional tag such as `it-IT` is reduced to `it`, and any other language gets English. That includes Spanish, German and French, which the Dashboard itself supports.

Automation messages are not translated: they contain what you wrote in the template.

## Keys

Reset, password and invitation messages use `RESEND_API_KEY`. The automation action uses `EMAIL_API_KEY` when it is set and `RESEND_API_KEY` otherwise, so setting only `EMAIL_API_KEY` leaves account emails without a key. The sender is `EMAIL_FROM`, which defaults to `Beech CMS <onboarding@resend.dev>`. All variables are in [Configuration](/reference/configuration).
