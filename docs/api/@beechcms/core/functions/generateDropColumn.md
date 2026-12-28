[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateDropColumn

# Function: generateDropColumn()

> **generateDropColumn**(`seed`, `alias`, `state`): `string`[]

Returns the `DROP COLUMN` SQL statements for removing a single field.
Drops the junction table for multi-relations, or alters the tables to drop the column (and its blind index).

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

The seed definition.

### alias

`string`

The alias of the branch to drop.

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

What the database holds for the seed.

## Returns

`string`[]

An array of SQL statements.
