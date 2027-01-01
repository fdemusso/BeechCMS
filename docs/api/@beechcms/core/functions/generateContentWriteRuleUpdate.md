[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateContentWriteRuleUpdate

# Function: generateContentWriteRuleUpdate()

> **generateContentWriteRuleUpdate**(`seed`): `string`[]

Replaces the rules of the content table alone, for a migration that adds columns to it and not to the draft
table: a rule on a column the table does not have makes every write fail.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

## Returns

`string`[]
