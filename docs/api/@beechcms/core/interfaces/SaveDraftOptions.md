[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / SaveDraftOptions

# Interface: SaveDraftOptions

Options of `saveDraft`. `ifMatch` is the draft's version: it does not hold when there is no pending draft.

## Extends

- [`RepositoryOptions`](RepositoryOptions.md)

## Properties

### actor?

> `optional` **actor?**: `object`

#### email?

> `optional` **email?**: `string`

#### id

> **id**: `string`

#### Inherited from

[`RepositoryOptions`](RepositoryOptions.md).[`actor`](RepositoryOptions.md#actor)

***

### ifMatch?

> `optional` **ifMatch?**: `number`

Optimistic concurrency guard for `update`: the `updated_at` the caller last read.
When set, the write only applies if the live row's `updated_at` still matches;
otherwise `update` throws [EntryConflictError](../classes/EntryConflictError.md).

#### Inherited from

[`RepositoryOptions`](RepositoryOptions.md).[`ifMatch`](RepositoryOptions.md#ifmatch)

***

### onlyIfAbsent?

> `optional` **onlyIfAbsent?**: `boolean`

Writes only when the entry has no pending draft. Takes precedence over `ifMatch`.
