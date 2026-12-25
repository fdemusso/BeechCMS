[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / parseWebhookSignatureHeader

# Function: parseWebhookSignatureHeader()

> **parseWebhookSignatureHeader**(`header`): [`ParsedWebhookSignature`](../interfaces/ParsedWebhookSignature.md) \| `null`

Parses a Stripe-style `t=<unix_sec>,v1=<hex>` webhook signature header.
Returns `null` if the timestamp or `v1` signature is missing or malformed.

## Parameters

### header

`string`

## Returns

[`ParsedWebhookSignature`](../interfaces/ParsedWebhookSignature.md) \| `null`
