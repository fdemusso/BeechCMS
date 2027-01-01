[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateDropFts

# Function: generateDropFts()

> **generateDropFts**(`seed`, `state`): `string`[]

Drops the full-text search triggers of a seed and, when the database has it, its table with the row numbers of
its entries. The name alone is not enough: `fts_p_data` is also where SQLite keeps the search index of a seed
called `p`.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### state

`Pick`&lt;[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md), `"tables"`&gt;

## Returns

`string`[]
