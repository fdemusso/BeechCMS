[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / resolveMediaFolderPaths

# Function: resolveMediaFolderPaths()

> **resolveMediaFolderPaths**(`folders`): `ReadonlyMap`&lt;`string`, readonly [`MediaFolderPathSegment`](../interfaces/MediaFolderPathSegment.md)[]&gt;

Path of every folder from the root down to the folder itself. A folder whose parent is missing
starts a path; a corrupt cycle stops at the first repeat.

## Parameters

### folders

readonly `Pick`&lt;[`MediaFolderRecord`](../interfaces/MediaFolderRecord.md), `"id"` \| `"name"` \| `"parentId"`&gt;[]

## Returns

`ReadonlyMap`&lt;`string`, readonly [`MediaFolderPathSegment`](../interfaces/MediaFolderPathSegment.md)[]&gt;
