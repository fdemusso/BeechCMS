[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / needsPrivacyRepair

# Function: needsPrivacyRepair()

> **needsPrivacyRepair**(`previous`, `next`, `columns`): `boolean`

Whether rows already stored have to be encrypted, hashed or indexed to match `next`.

## Parameters

### previous

[`Seed`](../interfaces/Seed.md) \| `null` \| `undefined`

The stored definition, if the seed has one.

### next

[`Seed`](../interfaces/Seed.md)

The definition being applied.

### columns

`ReadonlySet`&lt;`string`&gt;

The columns the content table had before the change. A field without one holds no value.

## Returns

`boolean`
