[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateFtsBackfill

# Function: generateFtsBackfill()

> **generateFtsBackfill**(`seed`): `string`[]

Fills the empty full-text table of a seed from its entries.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

The seed definition. Caller must have verified that it has searchable branches.

## Returns

`string`[]

The INSERT statements, in order.
