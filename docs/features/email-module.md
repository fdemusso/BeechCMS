---
title: Email
description: Which messages BeechCMS sends, how delivery providers are chosen, and why a failed message rarely reaches the user.
type: explanation
---

# Email

BeechCMS sends five kinds of message: a password reset link, a link that confirms a new account email, a security notice, an invitation, and whatever an automation's **Send email** action renders. To set up delivery, follow [Configure email](/build/configure-email).

## Providers

All five go through one small interface, `EmailProvider`, with a single `send` method. Two implementations ship:

| `EMAIL_PROVIDER` | Delivery |
|---|---|
| `resend` (default) | the Resend API |
| `smtp` | the HTTP API of Mailpit, for local development |

The name `smtp` is historical: it posts to Mailpit over HTTP and is not a general SMTP client. In production, Resend is the only built-in choice.

A project can bring its own service: it implements `EmailProvider` and passes it to the Worker as [`emailProvider`](/reference/app-config#emailprovider). That service then replaces Resend for every message. If it reports that it cannot send, email is off: falling back to Resend would hide a wrong configuration. The [reference of `EmailProvider`](/api/@beechcms/core/interfaces/EmailProvider) has a complete example.

## Why sending never blocks

Email is sent after the response. A password reset request takes the same path whether or not the account exists, so the answer does not reveal who is registered. A request to change the email works the same way for an address that is already in use.

The cost is that the user never sees a delivery error. An invitation is still created when no provider is configured, and the Dashboard gives you the link to pass on yourself. The reason is in the logs of the Worker: [Configure email](/build/configure-email#check-it) lists the lines to look for.

## When sending fails

A failure that can pass by itself is tried again: up to three attempts, after 1 and 3 seconds, or after the wait the service asks for. With Resend these are a lost connection, a request without an answer, an error of Resend (`5xx`) and too many requests per second. A wrong key, a sender that is not verified or a used-up quota fails at the first attempt, because a second one would fail too.

Every attempt carries the same idempotency key. Resend [recognizes it for 24 hours](https://resend.com/docs/dashboard/emails/idempotency-keys) and does not send the message twice, even when its first answer was lost. Your own service receives the key as well, and decides which failures are temporary by throwing [`EmailSendError`](/api/@beechcms/core/classes/EmailSendError). BeechCMS does not retry any other error, because the message may have left. Mailpit is not retried.

No retry starts later than 20 seconds after the first attempt. Cloudflare [stops the background work](https://developers.cloudflare.com/workers/runtime-apis/context/) of a request 30 seconds after the response. The emails that one saved entry triggers through automations share those 20 seconds, and each gets at least one attempt.

If the service is down for longer, the message is lost. A queue could hold it for hours, but it would also store the reset and invitation links, and each of those opens an account.

## Security notices

The owner of an account gets an email when:

- the password is changed, or reset from a link;
- a change of email is requested, and again when it is confirmed;
- two-factor authentication is turned on or off;
- sign-in is paused because of too many wrong passwords, or too many wrong two-factor codes.

Each message says when it happened, in the timezone of the site, and the address and place the request came from. It never holds a password, a code or a link that signs someone in. Its only link opens the page that asks for a password reset. The notice has no link when a reset would not help: after two-factor authentication is turned on, and after the email has changed.

Both notices about the email go to the address the account had before. They do not say the new one.

A pause sends one message, at the first attempt refused in the 15-minute window. Without that limit, whoever tries the passwords could also fill the inbox. An address without an account gets the same answer and no email, so the answer does not reveal who is registered.

The notices have no on and off switch. They exist for the case in which someone else is using the account, and that person could turn them off.

## Links point at `APP_URL`

Reset, confirmation and invitation links are built as `APP_URL` followed by `/admin/...`. Set `APP_URL` to the origin of your Worker, without `/admin`. When it is unset, the Worker uses the origin of the request.

## Multilingual support

The templates exist in the languages of the Dashboard: English, Italian, Spanish, German and French. A regional tag such as `it-IT` is reduced to `it`.

Security notices and the confirmation of a new email use the language stored with the account. The Dashboard stores it the first time the user signs in, and again each time they choose a language in **Settings** → **Language**. A notice can be triggered by a request that is not the owner's, so the language of that request comes second, then the default language of the site, then English. Reset and invitation emails use the language of the page they are requested from.

Automation messages are not translated: they contain what you wrote in the template.

## Keys

With Resend, every message uses `EMAIL_API_KEY` when it is set and `RESEND_API_KEY` otherwise. The sender is `EMAIL_FROM`, which defaults to `Beech CMS <onboarding@resend.dev>`. All variables are in [Configuration](/reference/configuration).
