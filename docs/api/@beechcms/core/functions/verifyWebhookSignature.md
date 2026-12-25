[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / verifyWebhookSignature

# Function: verifyWebhookSignature()

> **verifyWebhookSignature**(`body`, `signature`, `secret`, `options?`): `Promise`&lt;`boolean`&gt;

Verifies an inbound Stripe-style webhook signature (`t=<unix_sec>,v1=<hex>`)
against `${timestamp}.${body}` and enforces a replay tolerance window (300s by default).

## Parameters

### body

`string`

### signature

`string` \| `null` \| `undefined`

### secret

`string`

### options?

[`VerifyWebhookOptions`](../interfaces/VerifyWebhookOptions.md)

## Returns

`Promise`&lt;`boolean`&gt;
