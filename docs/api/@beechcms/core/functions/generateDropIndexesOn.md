[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateDropIndexesOn

# Function: generateDropIndexesOn()

> **generateDropIndexesOn**(`seed`, `columns`, `state`): `string`[]

Drops the engine's indexes on any of `columns` of the content table, under whatever alias they were named.
An index added by hand is not the engine's to remove: a rename carries it over and SQLite refuses a drop.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### columns

`string`[]

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

## Returns

`string`[]
