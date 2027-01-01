[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / planFtsRebuild

# Function: planFtsRebuild()

> **planFtsRebuild**(`seed`, `state`): `string`[]

Destructive FTS rebuild (sprint 06). SQLite cannot ALTER an fts5 table's
columns, so when a searchable branch is added, renamed, retyped, or dropped
the only correct fix is to drop and recreate the `fts_{slug}` virtual table
(and its insert/update/delete triggers), then backfill from `content_{slug}`.

A seed with no searchable branch gets only the drops, so no earlier index survives.
The returned statements are destructive and must run through ISchemaMutator.execDestructive, never execDdl.

`state` is what the database held for the seed when the change was planned.

Order: drop triggers → drop fts table → recreate table → recreate triggers →
backfill existing rows.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

## Returns

`string`[]
