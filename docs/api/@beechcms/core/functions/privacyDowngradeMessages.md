[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / privacyDowngradeMessages

# Function: privacyDowngradeMessages()

> **privacyDowngradeMessages**(`previous`, `next`): `string`[]

Changes that would leave stored values unreadable, one message per field: a digest cannot be turned back,
and ciphertext in a field declared plain would be served as it is. Empty when the change can be applied.

## Parameters

### previous

[`Seed`](../interfaces/Seed.md)

### next

[`Seed`](../interfaces/Seed.md)

## Returns

`string`[]
