[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateWriteRuleDrops

# Function: generateWriteRuleDrops()

> **generateWriteRuleDrops**(`seed`, `state`): `string`[]

`DROP TRIGGER` for everything [generateWriteRules](generateWriteRules.md) creates. SQLite refuses to drop a column they name.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### state

`Pick`&lt;[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md), `"foreignTables"`&gt;

## Returns

`string`[]
