[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateDropTable

# Function: generateDropTable()

> **generateDropTable**(`seed`, `state`): `string`[]

Returns every statement needed to fully remove a content type: the main table, the drafts table, the full-text
search table and triggers, and the junction tables.

Only tables in `state` are dropped, whatever the definition says now: one left by an earlier definition (drafts
since turned off) would be reused by the next seed with this slug, while one that only shares the name belongs
to another seed.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

The seed definition.

### state

`Pick`&lt;[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md), `"tables"`&gt;

What the database holds for the seed.

## Returns

`string`[]

An array of DROP TABLE / DROP TRIGGER SQL statements.
