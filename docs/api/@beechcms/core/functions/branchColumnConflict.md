[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / branchColumnConflict

# Function: branchColumnConflict()

> **branchColumnConflict**(`branch`, `seed`): `string` \| `null`

Reason the column of `branch` would collide with one the engine creates for this seed, or `null`. It depends on
the definition: `rank` is free on a number field and taken on a searchable text.

## Parameters

### branch

[`Branch`](../interfaces/Branch.md)

### seed

`Pick`&lt;[`Seed`](../interfaces/Seed.md), `"slug"` \| `"allowDrafts"` \| `"branches"`&gt;

## Returns

`string` \| `null`
