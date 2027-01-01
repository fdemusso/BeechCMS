[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateDropReferences

# Function: generateDropReferences()

> **generateDropReferences**(`keys`, `state`): `string`[]

Statements that remove the given foreign keys: a junction table is dropped whole, a column of a content table is
dropped with its indexes and write rules, from the drafts table too.

## Parameters

### keys

readonly [`PhysicalForeignKey`](../interfaces/PhysicalForeignKey.md)[]

### state

[`ReferenceColumnState`](../interfaces/ReferenceColumnState.md)

## Returns

`string`[]
