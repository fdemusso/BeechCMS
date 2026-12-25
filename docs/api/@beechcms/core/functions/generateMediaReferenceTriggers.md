[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateMediaReferenceTriggers

# Function: generateMediaReferenceTriggers()

> **generateMediaReferenceTriggers**(`seed`): `string`[]

Triggers that mark an entry of `seed` for a recompute of its public references on every write to the live
table: insert, update (soft delete, restore and draft publish included) and delete. Draft mirror tables are
left out on purpose: a draft never makes a file public. Marking in the database, not in application code,
means no write path can forget it. Idempotent (`IF NOT EXISTS`); call it after the content table exists.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

## Returns

`string`[]
