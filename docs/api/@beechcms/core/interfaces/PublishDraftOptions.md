[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / PublishDraftOptions

# Interface: PublishDraftOptions

Options of `publishDraft`.

## Properties

### check?

> `optional` **check?**: (`draft`) => `Promise`&lt;`void`&gt;

Judges the drafted values the repository read and is about to publish; `null` when the entry itself is the
draft. A rejection, usually a [DraftIncompleteError](../classes/DraftIncompleteError.md), leaves the draft and the live entry untouched.

#### Parameters

##### draft

`Record`&lt;`string`, `unknown`&gt; \| `null`

#### Returns

`Promise`&lt;`void`&gt;

***

### ifMatch?

> `optional` **ifMatch?**: `number`

The version the caller last read, as [ContentRepository.getPublishVersion](ContentRepository.md#getpublishversion) returns it. When it is no longer
current, `publishDraft` throws [DraftSaveConflictError](../classes/DraftSaveConflictError.md) (a draft is pending) or [EntryConflictError](../classes/EntryConflictError.md).
