[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateRevisionTriggers

# Function: generateRevisionTriggers()

> **generateRevisionTriggers**(`seed`): `string`[]

Triggers that bump the seed's revision on every write that can change a public read: the content
table (insert, update — soft delete, restore, draft publish and counters included — and delete) and
each multi-relation junction table, whose rows belong to the parent seed. Draft mirror tables are
left out on purpose: a draft never reaches a public read.

Idempotent (`IF NOT EXISTS`). Call it after the tables it names exist.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

## Returns

`string`[]
