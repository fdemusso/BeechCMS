[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateDropOrphanColumn

# Function: generateDropOrphanColumn()

> **generateDropOrphanColumn**(`seed`, `column`, `state`): `string`[]

Returns the SQL statements that drop an orphan column: one left in the physical table after its
branch was removed from the definition. Removes whatever covers it first, since SQLite refuses to
drop an indexed column.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

The seed definition (the column must not belong to it).

### column

`string`

The orphan column name.

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

What the database holds for the seed.

## Returns

`string`[]

An array of SQL statements.
