[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / isGroupValueEmpty

# Function: isGroupValueEmpty()

> **isGroupValueEmpty**(`value`, `fields`): `boolean`

True when a `group` value carries nothing: null, undefined, '' or a plain object whose every DECLARED sub-field
is effectively empty. Next to other sub-fields, a boolean counts as empty when it is `false`, so a form left
blank with a switched-off toggle does not make an optional group "present"; in a group of booleans only, `false`
is a value. A localized sub-field holding a locale
dictionary is empty when every translation in it is.

Anything that is not a plain object (array, number, non-empty string, boolean) is NOT empty, so the schema can
report the wrong type instead of swallowing it.

## Parameters

### value

`unknown`

The raw group value.

### fields

readonly [`Branch`](../interfaces/Branch.md)[]

The group's declared sub-fields.

## Returns

`boolean`

True when the group is effectively absent.
