[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateFreeIndexNames

# Function: generateFreeIndexNames()

> **generateFreeIndexNames**(`seed`, `state`): `string`[]

`CREATE INDEX IF NOT EXISTS` is silently skipped when the name is taken, so a name the database holds on
another column (left by a rename, or by a field that became encrypted) is freed first.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

## Returns

`string`[]
