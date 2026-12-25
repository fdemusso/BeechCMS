[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaReferenceUpdate

# Interface: MediaReferenceUpdate

The recomputed public references of one marked entry.

## Extends

- [`PendingMediaReference`](PendingMediaReference.md)

## Properties

### entryId

> **entryId**: `string`

#### Inherited from

[`PendingMediaReference`](PendingMediaReference.md).[`entryId`](PendingMediaReference.md#entryid)

***

### keys

> **keys**: readonly `string`[]

Files that public fields of the live entry reference; empty when the entry is gone, trashed or not public.

***

### scope

> **scope**: `string`

#### Inherited from

[`PendingMediaReference`](PendingMediaReference.md).[`scope`](PendingMediaReference.md#scope)

***

### seq

> **seq**: `number`

#### Inherited from

[`PendingMediaReference`](PendingMediaReference.md).[`seq`](PendingMediaReference.md#seq)

***

### signature

> **signature**: `string`

Publication signature the keys were computed with. The update is dropped if the stored one changed since.
