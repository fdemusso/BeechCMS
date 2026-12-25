[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaLibraryQuery

# Interface: MediaLibraryQuery

## Properties

### acceptType

> **acceptType**: `"image"` \| `"document"` \| `"video"` \| `"audio"` \| `"other"` \| `null`

Narrows the type inside the listing's scope; unlike `type`, it never spans every folder.

***

### allFolders

> **allFolders**: `boolean`

Every folder at once; `folderId` is ignored.

***

### cursor

> **cursor**: [`MediaLibraryCursor`](MediaLibraryCursor.md) \| `null`

***

### excludeKeys

> **excludeKeys**: readonly `string`[] \| `null`

Keys never listed. When set, `folderId` is ignored: the result spans every folder (as a search or a type does).

***

### folderId

> **folderId**: `string` \| `null`

null = root. Ignored when `allFolders`, `search`, `type` or `excludeKeys` is set.

***

### limit

> **limit**: `number`

***

### maxSizeBytes

> **maxSizeBytes**: `number` \| `null`

Files larger than this are not listed; null = no limit. Never spans every folder.

***

### order

> **order**: [`MediaLibraryOrder`](../type-aliases/MediaLibraryOrder.md)

***

### search

> **search**: `string` \| `null`

***

### sort

> **sort**: `"date"` \| `"name"` \| `"size"`

***

### type

> **type**: `"image"` \| `"document"` \| `"video"` \| `"audio"` \| `"other"` \| `null`
