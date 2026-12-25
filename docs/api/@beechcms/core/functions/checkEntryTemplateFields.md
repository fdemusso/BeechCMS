[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / checkEntryTemplateFields

# Function: checkEntryTemplateFields()

> **checkEntryTemplateFields**(`seed`, `values`): [`EntryTemplateFieldIssue`](../interfaces/EntryTemplateFieldIssue.md)[]

Reports every alias of `values` that a template may not carry: aliases the seed lacks (this includes
envelope columns such as `slug` and `status`) and restricted (hashed) fields. Empty means OK.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### values

`Record`&lt;`string`, `unknown`&gt;

## Returns

[`EntryTemplateFieldIssue`](../interfaces/EntryTemplateFieldIssue.md)[]
