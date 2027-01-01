[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateRuleRemoval

# Function: generateRuleRemoval()

> **generateRuleRemoval**(`table`, `rules`, `columns`): `string`[]

Takes `columns` out of the rules of `table`, whose stored rules are `rules`. SQLite refuses to drop a column they name.

## Parameters

### table

`string`

### rules

readonly [`WriteRule`](../interfaces/WriteRule.md)[]

### columns

`ReadonlySet`&lt;`string`&gt;

## Returns

`string`[]
