[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaLibraryFile

# Interface: MediaLibraryFile

## Properties

### createdAt

> **createdAt**: `number`

***

### displayName

> **displayName**: `string` \| `null`

***

### filename

> **filename**: `string`

***

### folderId

> **folderId**: `string` \| `null`

***

### folderPath

> **folderPath**: readonly [`MediaFolderPathSegment`](MediaFolderPathSegment.md)[]

***

### key

> **key**: `string`

***

### mimeType

> **mimeType**: `string`

***

### name

> **name**: `string`

***

### sizeBytes

> **sizeBytes**: `number`

***

### type

> **type**: `"image"` \| `"document"` \| `"video"` \| `"audio"` \| `"other"`

***

### uploadedBy

> **uploadedBy**: `string`

***

### url

> **url**: `string`

***

### usageCount

> **usageCount**: `number` \| `null`

References to the file from a recent scan (≤ 60 s old), readable or not; null when usage is unavailable.
