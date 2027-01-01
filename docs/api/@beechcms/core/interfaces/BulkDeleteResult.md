[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / BulkDeleteResult

# Interface: BulkDeleteResult

Per-id outcome of a bulk trash operation, mirroring `bulkUpdate`'s shape.

## Properties

### failed

> **failed**: `object`[]

`references` is set when `bulkPurge` refused an id because other entries still point to it.

#### id

> **id**: `string`

#### reason

> **reason**: `string`

#### references?

> `optional` **references?**: [`EntryReference`](EntryReference.md)[]

***

### succeeded

> **succeeded**: `string`[]
