[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateWriteRules

# Function: generateWriteRules()

> **generateWriteRules**(`seed`, `state?`): `string`[]

The triggers that hold the tables of `seed` to its definition. A draft may be incomplete, so its table takes
the value ranges and not the required fields. Run [generateWriteRuleDrops](generateWriteRuleDrops.md) first on a seed that exists.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### state?

`Pick`&lt;[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md), `"foreignTables"`&gt;

What the database holds for the seed: a draft table that belongs to another seed takes no rule.

## Returns

`string`[]
