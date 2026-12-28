[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateAddDraftColumns

# Function: generateAddDraftColumns()

> **generateAddDraftColumns**(`seed`, `columns`): `string`[]

`ADD COLUMN` statements for the branch columns an existing draft table does not have yet.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

The seed definition. Caller must have verified `seed.allowDrafts`.

### columns

`ReadonlySet`&lt;`string`&gt;

The columns content_\{slug\}_drafts has now.

## Returns

`string`[]

The ALTER TABLE statements.
