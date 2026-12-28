[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / exportFieldName

# Function: exportFieldName()

> **exportFieldName**(`branch`, `options?`): `string` \| `null`

The name a file gives the branch, or null when the file leaves it out. A restricted, masked or hidden
field is never exported; a confidential one only when asked for.

## Parameters

### branch

[`Branch`](../interfaces/Branch.md)

### options?

[`ExportProjectionOptions`](../interfaces/ExportProjectionOptions.md) = `{}`

## Returns

`string` \| `null`
