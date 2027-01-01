[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / sortSeedTables

# Function: sortSeedTables()

> **sortSeedTables**(`seed`, `columnsOf`): `Pick`&lt;[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md), `"tables"` \| `"foreignTables"`&gt;

Sorts the tables found in the database into the seed's own and the foreign ones. `columnsOf` holds the tables that exist.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### columnsOf

`ReadonlyMap`&lt;`string`, `ReadonlySet`&lt;`string`&gt;&gt;

## Returns

`Pick`&lt;[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md), `"tables"` \| `"foreignTables"`&gt;
