[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateRevisionTable

# Function: generateRevisionTable()

> **generateRevisionTable**(): `string`

The revisions table. Idempotent and emitted by the seed plans as well as by migration 0050, so a database
built from `planCreateSeed` alone (CLI, tests) never holds triggers that name a missing table.

## Returns

`string`
