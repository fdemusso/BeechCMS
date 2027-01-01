[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateRetypeBlockers

# Function: generateRetypeBlockers()

> **generateRetypeBlockers**(`seed`, `branch`, `state`): [`RetypeBlockerQuery`](../interfaces/RetypeBlockerQuery.md)[]

Queries for the entries whose value keeps [generateRetypeColumn](generateRetypeColumn.md) from running. Nothing is written when one
of them returns a row.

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

[`RetypeBlockerQuery`](../interfaces/RetypeBlockerQuery.md)[]

## Throws

If called on a multi-relation branch.
