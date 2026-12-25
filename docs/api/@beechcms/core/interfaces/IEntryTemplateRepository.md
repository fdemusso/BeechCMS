[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IEntryTemplateRepository

# Interface: IEntryTemplateRepository

Persistence for shared, per-seed entry templates (`entry_templates`). Every write is one statement, so each
method is atomic. Implementations own id minting and timestamps (IIdGenerator / IClock injected).

## Methods

### create()

> **create**(`input`, `updatedBy`): `Promise`&lt;[`EntryTemplateWriteResult`](../type-aliases/EntryTemplateWriteResult.md)&gt;

'limit-reached' at MAX_ENTRY_TEMPLATES_PER_SEED; 'name-taken' on a case-insensitive name clash in the seed.

#### Parameters

##### input

[`NewEntryTemplate`](NewEntryTemplate.md)

##### updatedBy

`string`

#### Returns

`Promise`&lt;[`EntryTemplateWriteResult`](../type-aliases/EntryTemplateWriteResult.md)&gt;

***

### get()

> **get**(`seedSlug`, `id`): `Promise`&lt;[`EntryTemplateRecord`](EntryTemplateRecord.md) \| `null`&gt;

#### Parameters

##### seedSlug

`string`

##### id

`string`

#### Returns

`Promise`&lt;[`EntryTemplateRecord`](EntryTemplateRecord.md) \| `null`&gt;

***

### listAllStoredValues()

> **listAllStoredValues**(): `Promise`&lt;`Readonly`&lt;`Record`&lt;`string`, [`StoredEntryTemplateValue`](../type-aliases/StoredEntryTemplateValue.md)&gt;&gt;[]&gt;

The stored values of every template of every seed, including seeds that are soft-deleted (their templates are
restorable with them). Used by media reference checks; order is unspecified.

#### Returns

`Promise`&lt;`Readonly`&lt;`Record`&lt;`string`, [`StoredEntryTemplateValue`](../type-aliases/StoredEntryTemplateValue.md)&gt;&gt;[]&gt;

***

### listBySeed()

> **listBySeed**(`seedSlug`): `Promise`&lt;[`EntryTemplateRecord`](EntryTemplateRecord.md)[]&gt;

Creation order (created_at, then insertion order).

#### Parameters

##### seedSlug

`string`

#### Returns

`Promise`&lt;[`EntryTemplateRecord`](EntryTemplateRecord.md)[]&gt;

***

### remove()

> **remove**(`seedSlug`, `id`): `Promise`&lt;`boolean`&gt;

true when a row was deleted. Hard delete (brief rule 13).

#### Parameters

##### seedSlug

`string`

##### id

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### update()

> **update**(`seedSlug`, `id`, `patch`, `updatedBy`): `Promise`&lt;[`EntryTemplateWriteResult`](../type-aliases/EntryTemplateWriteResult.md)&gt;

'not-found' when (seedSlug, id) does not exist; 'name-taken' on a rename clash.

#### Parameters

##### seedSlug

`string`

##### id

`string`

##### patch

[`EntryTemplatePatch`](EntryTemplatePatch.md)

##### updatedBy

`string`

#### Returns

`Promise`&lt;[`EntryTemplateWriteResult`](../type-aliases/EntryTemplateWriteResult.md)&gt;
