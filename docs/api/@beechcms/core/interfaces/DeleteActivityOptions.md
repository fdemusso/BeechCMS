[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / DeleteActivityOptions

# Interface: DeleteActivityOptions

## Properties

### category

> **category**: `"security"` \| `"routine"`

`security`: the types in `SECURITY_ENTITY_TYPES`. `routine`: every other one.

***

### createdBefore

> **createdBefore**: `number`

Upper bound (exclusive) for `createdAt` in seconds since epoch.

***

### limit

> **limit**: `number`

Hard upper bound on the number of rows deleted.
