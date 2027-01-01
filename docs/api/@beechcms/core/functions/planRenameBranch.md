[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / planRenameBranch

# Function: planRenameBranch()

> **planRenameBranch**(`seed`, `from`, `to`, `state`): `string`[]

Everything a field rename needs: [generateRenameColumn](generateRenameColumn.md), the write rules and, for a multi-relation, the
triggers of the renamed junction table under its new name. Destructive: run through `ISchemaMutator.execDestructive`.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### from

`string`

### to

`string`

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

## Returns

`string`[]
