[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateMediaReferenceTables

# Function: generateMediaReferenceTables()

> **generateMediaReferenceTables**(): `string`[]

The three index tables. Idempotent and emitted by the seed plans as well as by migration 0053, so a database
built from `planCreateSeed` alone (CLI, tests) never holds triggers that name a missing table.

## Returns

`string`[]
