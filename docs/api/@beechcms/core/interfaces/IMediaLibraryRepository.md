[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IMediaLibraryRepository

# Interface: IMediaLibraryRepository

Library view of tracked media (`media_objects`) and its virtual folders (`media_folders`).
Never changes a key, never touches storage. Every write is one statement or one D1 batch whose
guards decide the outcome; a 0-row write is re-read only to name the reason. Implementations own
id minting and timestamps (IIdGenerator / IClock injected).

## Methods

### createFolder()

> **createFolder**(`input`, `updatedBy`): `Promise`&lt;[`MediaFolderWriteResult`](../type-aliases/MediaFolderWriteResult.md)&gt;

#### Parameters

##### input

[`NewMediaFolder`](NewMediaFolder.md)

##### updatedBy

`string`

#### Returns

`Promise`&lt;[`MediaFolderWriteResult`](../type-aliases/MediaFolderWriteResult.md)&gt;

***

### deleteFolder()

> **deleteFolder**(`id`): `Promise`&lt;[`MediaFolderDeleteResult`](../type-aliases/MediaFolderDeleteResult.md)&gt;

Deletes only an empty folder; returns the deleted row for the activity entry.

#### Parameters

##### id

`string`

#### Returns

`Promise`&lt;[`MediaFolderDeleteResult`](../type-aliases/MediaFolderDeleteResult.md)&gt;

***

### getFile()

> **getFile**(`key`): `Promise`&lt;[`MediaLibraryFileRecord`](MediaLibraryFileRecord.md) \| `null`&gt;

#### Parameters

##### key

`string`

#### Returns

`Promise`&lt;[`MediaLibraryFileRecord`](MediaLibraryFileRecord.md) \| `null`&gt;

***

### getFiles()

> **getFiles**(`keys`): `Promise`&lt;[`MediaLibraryFileRecord`](MediaLibraryFileRecord.md)[]&gt;

Tracked rows among `keys`; untracked keys are absent. Order not guaranteed.

#### Parameters

##### keys

readonly `string`[]

#### Returns

`Promise`&lt;[`MediaLibraryFileRecord`](MediaLibraryFileRecord.md)[]&gt;

***

### getFolder()

> **getFolder**(`id`): `Promise`&lt;[`MediaFolderRecord`](MediaFolderRecord.md) \| `null`&gt;

#### Parameters

##### id

`string`

#### Returns

`Promise`&lt;[`MediaFolderRecord`](MediaFolderRecord.md) \| `null`&gt;

***

### listFiles()

> **listFiles**(`query`): `Promise`&lt;[`MediaLibraryPage`](MediaLibraryPage.md)&gt;

#### Parameters

##### query

[`MediaLibraryQuery`](MediaLibraryQuery.md)

#### Returns

`Promise`&lt;[`MediaLibraryPage`](MediaLibraryPage.md)&gt;

***

### listFolders()

> **listFolders**(): `Promise`&lt;[`MediaFolderRecord`](MediaFolderRecord.md)[]&gt;

Every folder (bounded by MAX_MEDIA_FOLDERS), ordered by name then id.

#### Returns

`Promise`&lt;[`MediaFolderRecord`](MediaFolderRecord.md)[]&gt;

***

### moveFiles()

> **moveFiles**(`keys`, `folderId`): `Promise`&lt;[`MediaFilesMoveResult`](../type-aliases/MediaFilesMoveResult.md)&gt;

All or nothing. `moved` counts the files whose folder actually changed.

#### Parameters

##### keys

readonly `string`[]

##### folderId

`string` \| `null`

#### Returns

`Promise`&lt;[`MediaFilesMoveResult`](../type-aliases/MediaFilesMoveResult.md)&gt;

***

### renameFile()

> **renameFile**(`key`, `displayName`): `Promise`&lt;[`MediaLibraryFileRecord`](MediaLibraryFileRecord.md) \| `null`&gt;

null resets to the file name. Returns null when the key is not tracked.

#### Parameters

##### key

`string`

##### displayName

`string` \| `null`

#### Returns

`Promise`&lt;[`MediaLibraryFileRecord`](MediaLibraryFileRecord.md) \| `null`&gt;

***

### summarizeFiles()

> **summarizeFiles**(`filter`): `Promise`&lt;[`MediaLibrarySummary`](MediaLibrarySummary.md)&gt;

Count and total size of every file the filter matches (no cursor, no limit).

#### Parameters

##### filter

[`MediaLibraryFilter`](../type-aliases/MediaLibraryFilter.md)

#### Returns

`Promise`&lt;[`MediaLibrarySummary`](MediaLibrarySummary.md)&gt;

***

### updateFolder()

> **updateFolder**(`id`, `patch`, `updatedBy`): `Promise`&lt;[`MediaFolderWriteResult`](../type-aliases/MediaFolderWriteResult.md)&gt;

#### Parameters

##### id

`string`

##### patch

[`MediaFolderPatch`](MediaFolderPatch.md)

##### updatedBy

`string`

#### Returns

`Promise`&lt;[`MediaFolderWriteResult`](../type-aliases/MediaFolderWriteResult.md)&gt;
