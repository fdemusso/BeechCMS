[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / mediaLibraryTypeOf

# Function: mediaLibraryTypeOf()

> **mediaLibraryTypeOf**(`mimeType`): `"image"` \| `"document"` \| `"video"` \| `"audio"` \| `"other"`

Library type of a MIME type, read from its base type (parameters stripped, lowercased).
Archives and anything unknown are `other`. The D1 type filter classifies rows the same way.

## Parameters

### mimeType

`string`

## Returns

`"image"` \| `"document"` \| `"video"` \| `"audio"` \| `"other"`
