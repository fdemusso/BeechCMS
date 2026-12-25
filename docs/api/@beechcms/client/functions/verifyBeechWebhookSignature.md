[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / verifyBeechWebhookSignature

# Function: verifyBeechWebhookSignature()

> **verifyBeechWebhookSignature**(`options`): `Promise`&lt;`boolean`&gt;

Validates an inbound BeechCMS webhook signature (`t=<unix_sec>,v1=<hex>`) in constant time
and enforces a replay tolerance window (300 seconds by default).
Returns `false` without throwing if the payload, signature, timestamp, or secret is invalid or expired.

## Parameters

### options

[`VerifyWebhookSignatureOptions`](../interfaces/VerifyWebhookSignatureOptions.md)

## Returns

`Promise`&lt;`boolean`&gt;
