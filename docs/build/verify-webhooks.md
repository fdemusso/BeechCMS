---
title: Verify webhook signatures
description: Check that a webhook request comes from your BeechCMS Worker.
type: how-to
---

# Verify webhook signatures

Sign the webhooks your Worker sends, and reject requests that fail the check on the receiving side.

You need a BeechCMS project, a receiver reachable over public HTTPS, and permission to manage automations.

## Set the signing secret

Store a random value as `WEBHOOK_SECRET` on the CMS Worker:

```bash
npx wrangler secret put WEBHOOK_SECRET
```

For `npm run dev`, add `WEBHOOK_SECRET=<value>` to `.dev.vars` instead. Store the same value in the receiver.

> [!WARNING]
> Without the secret, the Worker still sends webhooks, unsigned. A receiver that skips verification accepts requests from anyone.

## Add a webhook action

1. In the Dashboard, open a content type and select **Automation** in the toolbar.
2. Select **New automation**, enter a name and choose a trigger.
3. Add a **Webhook** action with method `POST` and your receiver URL.
4. Enter a **Body template**, then select **Enable**.

::: v-pre

```json
{ "slug": "{{this.slug}}" }
```

Keep the quotes around each placeholder. The Worker escapes the value for a JSON string but does not add the quotes. A missing value becomes an empty string.

:::

The body contains only what the template says. Add every value the receiver needs.

## Verify the request

Install the client package in the receiver:

```bash
npm install @beechcms/client
```

This receiver is a Cloudflare Worker:

```typescript
import {
  BEECH_SIGNATURE_HEADER,
  WebhookVerificationError,
  constructWebhookEvent,
} from '@beechcms/client/webhooks'

export default {
  async fetch(request: Request, env: { WEBHOOK_SECRET: string }): Promise<Response> {
    try {
      const event = await constructWebhookEvent<{ slug: string }>({
        payload: await request.text(),
        signature: request.headers.get(BEECH_SIGNATURE_HEADER),
        secret: env.WEBHOOK_SECRET,
      })
      console.log('verified', event.slug)
      return new Response(null, { status: 204 })
    } catch (error) {
      if (error instanceof WebhookVerificationError) {
        return new Response('Invalid signature', { status: 401 })
      }
      return new Response('Invalid body', { status: 400 })
    }
  },
}
```

Pass the raw text of the body. If you parse it and serialize it again, the bytes can change and the check fails.

## Check the result

Make a change that matches the trigger, then watch the logs of the receiver. For a Worker, run this in its folder:

```bash
npx wrangler tail
```

A valid request logs `verified` followed by the slug.

## Fix a failing delivery

The Worker does not retry a failed webhook. It logs `[automations] action failed` and runs the next action.

| Symptom | Cause |
|---|---|
| `401` from the receiver | The two secrets differ, or the request is older than 300 seconds |
| No signature header | `WEBHOOK_SECRET` is missing on the CMS Worker |
| Delivery fails with a `3xx` status | Redirects are not followed; use the final URL |
| Delivery times out | The receiver took more than 8 seconds to respond |

Every option of the verification functions is in the [Client SDK reference](/reference/client-sdk).

## Related

- [Create automations](/build/create-automations)
- [Webhooks](/features/webhooks)
