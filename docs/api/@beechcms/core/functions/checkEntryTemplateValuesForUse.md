[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / checkEntryTemplateValuesForUse

# Function: checkEntryTemplateValuesForUse()

> **checkEntryTemplateValuesForUse**(`seed`, `values`, `options`): [`EntryTemplateUseCheck`](../interfaces/EntryTemplateUseCheck.md)

Checks opened template values against the seed's current fields, one alias at a time: a failed parse
empties the engine's `data` for the whole payload, so one bad value must not hide the others.
The options are those used when a template is saved, so "fits" means the same at use as at save.
Never throws; does not decrypt, resolve or filter permissions.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### values

`Record`&lt;`string`, `unknown`&gt;

### options

[`CheckEntryTemplateValuesForUseOptions`](../interfaces/CheckEntryTemplateValuesForUseOptions.md)

## Returns

[`EntryTemplateUseCheck`](../interfaces/EntryTemplateUseCheck.md)
