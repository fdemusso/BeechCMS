[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / sealEntryTemplateValues

# Function: sealEntryTemplateValues()

> **sealEntryTemplateValues**(`seed`, `sanitized`, `privacy`): `Promise`&lt;`Readonly`&lt;`Record`&lt;`string`, [`StoredEntryTemplateValue`](../type-aliases/StoredEntryTemplateValue.md)&gt;&gt;&gt;

Binds sanitized alias-keyed values to Branch IDs and seals the confidential ones.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### sanitized

`Record`&lt;`string`, `unknown`&gt;

### privacy

[`IPrivacyService`](../interfaces/IPrivacyService.md)

## Returns

`Promise`&lt;`Readonly`&lt;`Record`&lt;`string`, [`StoredEntryTemplateValue`](../type-aliases/StoredEntryTemplateValue.md)&gt;&gt;&gt;

## Throws

Error when an alias is unknown or restricted (callers run [checkEntryTemplateFields](checkEntryTemplateFields.md) first).
