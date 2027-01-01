[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateRetypeColumn

# Function: generateRetypeColumn()

> **generateRetypeColumn**(`seed`, `branch`, `state`): `string`[]

Returns the statements that change a column's SQL type in place, converting every value with `retypeExpression`.

A value that cannot be converted makes the batch fail: [generateRetypeBlockers](generateRetypeBlockers.md) finds them beforehand, but
an entry can still be written between that check and this change.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

The seed definition, still carrying the old type.

### branch

[`Branch`](../interfaces/Branch.md)

The target branch definition (carrying the new type).

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

What the database holds for the seed.

## Returns

`string`[]

An array of SQL statements.

## Throws

If called on a multi-relation branch.
