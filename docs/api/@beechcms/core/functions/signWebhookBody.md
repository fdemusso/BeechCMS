[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / signWebhookBody

# Function: signWebhookBody()

> **signWebhookBody**(`body`, `secret`, `timestampSeconds?`): `Promise`&lt;`string`&gt;

Signs a raw request body with a Unix timestamp (seconds) in Stripe-style format:
`t=<unix_sec>,v1=<hex>` over `${timestamp}.${body}`.

## Parameters

### body

`string`

### secret

`string`

### timestampSeconds?

`number` = `...`

## Returns

`Promise`&lt;`string`&gt;
