[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateDropCiphertextIndexes

# Function: generateDropCiphertextIndexes()

> **generateDropCiphertextIndexes**(`seed`): `string`[]

Drops the value index of every encrypted branch. Versions up to 0.13.0 created one on the ciphertext, and a
plain branch that becomes encrypted leaves its own behind. Dropping an index never touches data.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

## Returns

`string`[]
