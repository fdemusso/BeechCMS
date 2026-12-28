[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / deriveEntrySlug

# Function: deriveEntrySlug()

> **deriveEntrySlug**(`seed`, `values`): `string`

The slug of a new entry that was sent without one.

## Parameters

### seed

`SlugSeed`

The entry's content type.

### values

`Record`&lt;`string`, `unknown`&gt;

The entry's values by alias, one plain value per field (a localized field already resolved).

## Returns

`string`

The slug built from the first of [slugSourceBranches](slugSourceBranches.md) that yields one, or `''` when none
does: the caller then uses an id-based slug.
