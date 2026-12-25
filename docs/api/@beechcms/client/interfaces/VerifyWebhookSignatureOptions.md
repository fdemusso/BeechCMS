[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / VerifyWebhookSignatureOptions

# Interface: VerifyWebhookSignatureOptions

## Properties

### nowSeconds?

> `optional` **nowSeconds?**: `number`

Current Unix timestamp in seconds (defaults to `Math.floor(Date.now() / 1000)`).

***

### payload

> **payload**: `string`

***

### secret

> **secret**: `string`

***

### signature

> **signature**: `string` \| `null` \| `undefined`

***

### toleranceSeconds?

> `optional` **toleranceSeconds?**: `number` \| `null`

Maximum allowed age (and future clock skew) in seconds. Defaults to 300 (5 minutes). Pass `null` to disable timestamp age enforcement.
