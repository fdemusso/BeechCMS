[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateStaleIndexDrops

# Function: generateStaleIndexDrops()

> **generateStaleIndexDrops**(`seed`, `state`): `string`[]

Drops the engine's indexes that stand in the way of the ones the definition asks for:
- one that holds an expected name on another column (left by a rename), since `IF NOT EXISTS` would skip it;
- one that covers an expected column under another name, now a duplicate;
- one on a column that holds ciphertext: it uses a random IV, so no lookup could ever match.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

## Returns

`string`[]
