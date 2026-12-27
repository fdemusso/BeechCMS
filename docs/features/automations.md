---
title: Automations Engine
description: Trigger automated workflows, webhooks, and transactional emails on content lifecycle events.
---

# Automations Engine

Automations in BeechCMS allow you to trigger automated workflows—such as sending transactional emails, dispatching webhooks, updating fields, or generating new records—based on content lifecycle events (`create`, `update`, `delete`) or recurring schedules (`cron`).

Automations are scoped per Seed and configured visually in the dashboard: open any content collection from the sidebar (e.g. **Articoli**, **Customers**) and click the **Automations** button in the top toolbar to open the lateral automations panel.

## Permissions

Seeing, creating, changing, switching on and off, and deleting automations needs the `manage_automations` permission at the global scope. The same applies to the `/api/automations` routes and to the `automations:read` and `automations:write` OAuth scopes. Saving an automation also needs the rights it uses, such as `content:create` on the target of a **create entry** action: see [Roles and permissions](/manage/roles-permissions#automations).

## Architecture & Triggers

An automation rule consists of three building blocks:

- **Trigger**: The event that initiates the workflow.
  - **Lifecycle Events**: `create`, `update`, or `delete` on any specified Seed.
  - **Schedule (`cron`)**: Recurring time intervals (e.g. daily summaries, weekly cleanups), written as a standard five-field cron expression evaluated in UTC. An expression that cannot fire is rejected when the automation is saved.
- **Conditions**: Optional logical rules (e.g. `status == 'published'`, `priority == 'high'`) that must evaluate to true for execution to proceed.
- **Actions**: A sequential pipeline of operations executed in exact order.

<p align="center">
  <img src="/images/automations-engine-pipeline.svg" alt="BeechCMS Automations Pipeline: Trigger, Filter & Actions" style="width: 100%; max-width: 860px; margin: 16px 0;" />
</p>

## Supported Actions

BeechCMS provides five core action types:

| Action | Function | Example Use Case |
| :--- | :--- | :--- |
| `send_mail` | Sends transactional HTML emails via [Resend](https://resend.com/) | Send confirmation emails on new contact form submissions |
| `webhook` | Dispatches secure HTTP requests to external APIs | Notify Slack, Discord, Zapier, or n8n of new publications |
| `edit_field` | Updates field values on an existing Fruit | Auto-assign tickets or increment view counters |
| `create_entry` | Spawns a new Fruit in any Seed | Generate an audit record or welcome ticket |
| `set_variable` | Preloads data from other Seeds for use in later actions | Fetch author details or calculate category aggregates |

## Variables & Templating

Actions execute sequentially. You can interpolate data from the triggering item (`this`) or from declared variables using the double-brace syntax `\{\{this.field\}\}`.

### Single Record Mode

Declare a variable with a `fixed_id` (either a literal ID or an interpolated value like `\{\{this.author_id\}\}`):

- `\{\{author\}\}`: The entire object (or `null` if not found).
- `\{\{author.name\}\}`: The author's name.
- `\{\{author.email\}\}`: The author's email address.

### Collection Mode & Aggregates

When `fixed_id` is omitted, `set_variable` loads up to 10,000 records from a target Seed (a larger Seed is read partially and a warning is logged), allowing powerful aggregates and navigation:

- **`\{\{posts.count\}\}`**: Total count of matching items.
- **`\{\{orders.sum.total\}\}`**: Sum of a numeric Branch (`total`).
- **`\{\{orders.avg.total\}\}`**: Average over the records that hold a number; empty values are ignored.
- **`\{\{posts.min.publishedAt\}\}`**: Minimum date/value.
- **`\{\{posts.max.publishedAt\}\}`**: Maximum date/value.
- **`\{\{tags.pluck.name\}\}`**: Comma-separated list of up to 100 values.
- **`\{\{posts.firstone.title\}\}`**: The title of the first item in the collection.
- **`\{\{posts.lastone.id\}\}`**: The ID of the last item in the collection.

### Inline Filtering & Selectors

You can apply inline filters directly inside template tags:

- **Inline Filter**: `\{\{posts.(status=published).count\}\}` (counts only published items).
- **Date Comparison**: `\{\{posts.(publishedAt>1740000000).count\}\}`.
- **Array Selector**: `\{\{posts.array[art-001,art-002].count\}\}`.

## Webhook Integration

Webhooks allow seamless integration with external automation platforms (n8n, Make, Zapier, or custom backends).

### Payload Example

```json
{
  "event": "content.published",
  "trigger": {
    "title": "\{\{this:title\}\}",
    "slug": "\{\{this:slug\}\}",
    "status": "\{\{this:status\}\}",
    "publishedAt": "\{\{this:publishedAt\}\}"
  },
  "collection": {
    "total_articles": "\{\{articles.count\}\}",
    "published_count": "\{\{articles.(status=published).count\}\}",
    "all_titles": "\{\{articles.pluck.title\}\}"
  },
  "latest": {
    "id": "\{\{articles.firstone.id\}\}",
    "title": "\{\{articles.firstone.title\}\}"
  }
}
```

### Request Headers

A webhook can send your own headers, such as an `Authorization` token. Their values are treated as credentials: they are stored encrypted with `PRIVACY_MASTER_KEY` and are never shown again, so the editor and the API return only the header names. Without the key, saving a webhook with headers fails. Changing the webhook URL means entering the values again. See [Webhook headers](/reference/automations-api#webhook-headers).

### Security & SSRF Protection

BeechCMS enforces strict security rules on all outbound webhooks:

- **HTTPS Required**: Insecure `http://` webhook endpoints are rejected.
- **SSRF Defense**: Private and loopback addresses (`localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `100.64.0.0/10`, and the IPv6 loopback, unique-local `fc00::/7` and link-local `fe80::/10` ranges) are blocked to prevent attacks against cloud infrastructure. IPv6 forms that wrap an IPv4 address (IPv4-mapped `::ffff:`, NAT64 `64:ff9b::`, 6to4 `2002::`) are checked against the IPv4 address they carry.
- **Checked again at delivery**: The URL is validated when the automation is saved and again right before each request is sent (the delivery check is skipped only when `ENV=development`, so local webhook sinks keep working). Redirect responses are not followed and count as a failed delivery.
- **Hostnames are not resolved**: The check applies to the address written in the URL. A public hostname whose DNS record points at an internal address is not detected by BeechCMS itself.

### HMAC Signature Verification

Every outgoing webhook includes the header `X-BeechCMS-Signature: t=<unix_sec>,v1=<hex>` when `WEBHOOK_SECRET` is configured in your Worker, computed as HMAC-SHA256 over `${t}.${rawBody}`.

**Files in webhooks and emails**: a media URL of this Worker that a template inserts (a `file` field) is delivered with a read grant minted at delivery time and valid for 24 hours, so the receiver can open a private file. The signature covers the body with the grants in it. Stored entries keep bare URLs. After expiry the receiver fetches the entry through the authenticated API for a fresh URL. See [Who can read a file](/features/media-engine#who-can-read-a-file).

Set the secret in production:

```bash
npx wrangler secret put WEBHOOK_SECRET --env production
```

#### Verification Example (Client SDK or Node.js)

Using `@beechcms/client/webhooks` is recommended (constant-time comparison + 300s replay window):

```typescript
import { constructWebhookEvent, BEECH_SIGNATURE_HEADER } from '@beechcms/client/webhooks'

const event = await constructWebhookEvent({
  payload: await request.text(),
  signature: request.headers.get(BEECH_SIGNATURE_HEADER),
  secret: process.env.WEBHOOK_SECRET!,
})
```

Manual verification in Node.js:

```typescript
import { createHmac, timingSafeEqual } from 'node:crypto'

export function verifyWebhookSignature(
  body: string,
  signature: string,
  secret: string,
  toleranceSeconds = 300,
): boolean {
  const parts = Object.fromEntries(signature.split(',').map((p) => p.trim().split('=')))
  const timestamp = Number(parts.t)
  if (!Number.isSafeInteger(timestamp) || !parts.v1) return false
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > toleranceSeconds) return false

  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
  const a = Buffer.from(expected, 'hex')
  const b = Buffer.from(parts.v1, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}
```

## Email Delivery

When using the `send_mail` action, BeechCMS uses [Resend](https://resend.com/) by default to dispatch transactional emails with zero latency.

1. Ensure `RESEND_API_KEY` is configured in your environment.
2. In the automation builder, configure **To**, **Subject**, and **Body** using dynamic template placeholders (e.g. `Hello \{\{this.name\}\}, thank you for your inquiry!`).
3. Emails are dispatched asynchronously with automatic retries.

> [!TIP] Custom Email Providers
> While Resend is configured as the default delivery engine, BeechCMS uses a modular `EmailProvider` architecture. You can easily connect SMTP (such as Mailpit in local development), SendGrid, Postmark, Mailgun, or any custom provider. Learn how in the **[Email Module Guide](/features/email-module)**.
