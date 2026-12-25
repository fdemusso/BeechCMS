[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / VerifyWebhookOptions

# Interface: VerifyWebhookOptions

## Properties

### nowSeconds?

> `optional` **nowSeconds?**: `number`

Current Unix timestamp in seconds (defaults to `Math.floor(Date.now() / 1000)`).

***

### toleranceSeconds?

> `optional` **toleranceSeconds?**: `number` \| `null`

Maximum allowed age (and future clock skew) in seconds. Defaults to 300 (5 minutes). Pass `null` to disable timestamp age enforcement.
