---
title: Webhook delivery
description: How BeechCMS sends a webhook, what the request contains, and what it does not guarantee.
type: explanation
---

# Webhook delivery

BeechCMS has one kind of outgoing webhook: the **Webhook** action of an [automation](/features/automations). There is no separate list of subscriptions and no fixed event payload. You choose the trigger, the URL and the body.

## One direct request

The Worker calls your URL with `fetch` and waits at most 8 seconds. There is no queue and no retry. A timeout, a non-2xx status or a redirect counts as a failure, which is logged and dropped.

We keep it direct so that a new project needs no queue or third-party service. The cost is that a receiver that is down misses the event. Treat a webhook as a hint to fetch the current data, not as the record of what happened.

## What the request contains

- **Body.** The rendered body template, `{}` when the template is empty. Values inserted by templates are escaped for a JSON string. A `GET` webhook has no body.
- **Headers.** `Content-Type: application/json` when there is a body, your own headers, and the signature.
- **Files.** A media URL of this Worker in the body gets a read grant that lasts 24 hours, so the receiver can open a private file. See [Who can read a file](/features/media-engine#who-can-read-a-file).

Your header values are treated as credentials. They are stored encrypted with `PRIVACY_MASTER_KEY`, and the Dashboard and API return only their names.

## Signatures

When `WEBHOOK_SECRET` is set, the request carries `X-BeechCMS-Signature: t=<unix_seconds>,v1=<hex>`, an HMAC-SHA256 over the timestamp, a dot and the body. The timestamp lets a receiver reject replays. Without the secret the Worker still sends the request, unsigned, and logs a warning.

To check the signature, follow [Verify webhooks](/build/verify-webhooks).

## Which URLs are accepted

The URL must use HTTPS and must not point at a private or loopback address. The Worker checks this when the automation is saved and again before each request. Redirects are not followed, because the target of a redirect has not been checked.

With `ENV=development` the check before delivery is skipped, so that a local receiver works.

## Incoming QStash calls

`/api/webhooks/qstash` is not part of this. It receives calls from Upstash QStash that create Dashboard notifications, see [Observability](/features/observability).
