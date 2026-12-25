[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / openEntryTemplateValues

# Function: openEntryTemplateValues()

> **openEntryTemplateValues**(`seed`, `stored`, `privacy`, `options`): `Promise`&lt;[`OpenedEntryTemplateValues`](../interfaces/OpenedEntryTemplateValues.md)&gt;

Turns a stored blob back into alias-keyed values in seed branch order. Never throws: values of deleted or
restricted fields, undecryptable values and unregistered locales are dropped; confidential values the caller
may not read are listed in `concealed` instead.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### stored

[`StoredEntryTemplateValues`](../type-aliases/StoredEntryTemplateValues.md)

### privacy

[`IPrivacyService`](../interfaces/IPrivacyService.md)

### options

[`OpenEntryTemplateOptions`](../interfaces/OpenEntryTemplateOptions.md)

## Returns

`Promise`&lt;[`OpenedEntryTemplateValues`](../interfaces/OpenedEntryTemplateValues.md)&gt;
