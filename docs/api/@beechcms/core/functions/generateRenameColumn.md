[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateRenameColumn

# Function: generateRenameColumn()

> **generateRenameColumn**(`seed`, `from`, `to`, `state`): `string`[]

Returns the `RENAME COLUMN` SQL statements for renaming a field's alias.
For a multi-relation branch, renames the junction table (+ drafts junction table) instead.
The blind index column and every index follow the new alias: they are named after it, so left under the
old one a later change could not find them, and a new field with that alias could not create its own.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

The seed definition.

### from

`string`

The old alias.

### to

`string`

The new alias.

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

What the database holds for the seed.

## Returns

`string`[]

An array of SQL statements.
