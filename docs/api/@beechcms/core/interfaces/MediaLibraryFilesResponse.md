[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaLibraryFilesResponse

# Interface: MediaLibraryFilesResponse

## Properties

### items

> **items**: [`MediaLibraryFile`](MediaLibraryFile.md)[]

***

### nextCursor

> **nextCursor**: `string` \| `null`

***

### unused

> **unused**: \{ `bytes`: `number`; `files`: `number`; \} \| `null`

Count and bytes of every file matching the filter, across all folders; only with `unused=true`.
