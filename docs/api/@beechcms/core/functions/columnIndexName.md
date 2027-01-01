[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / columnIndexName

# Function: columnIndexName()

> **columnIndexName**(`slug`, `column`): `string`

Name of the index on one column of the content table. `:` cannot occur in a slug or an alias, so no two
columns of any two seeds share a name: with `_`, `IF NOT EXISTS` could silently skip an index.

## Parameters

### slug

`string`

### column

`string`

## Returns

`string`
