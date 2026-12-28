[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / exportColumns

# Function: exportColumns()

> **exportColumns**(`seed`, `options?`): `string`[]

The ordered column projection for exporting `seed`: system columns, then one column per
scalar branch in declaration order, named as [exportFieldName](exportFieldName.md) names it. Non-flat
branches are omitted — this projection is only ever used for CSV, and
`checkFormatCompatibility` has already refused a seed that has any. NDJSON export does
not call this.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### options?

[`ExportProjectionOptions`](../interfaces/ExportProjectionOptions.md) = `{}`

## Returns

`string`[]
