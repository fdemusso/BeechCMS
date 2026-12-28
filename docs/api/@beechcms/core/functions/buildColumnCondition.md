[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / buildColumnCondition

# Function: buildColumnCondition()

> **buildColumnCondition**(`seed`, `table`, `filter`, `bindings`, `locale?`): `string`

The conditions of one plain column, ANDed, for reads that are not `buildSelectQuery` (the widgets).
Nothing is skipped: a condition that cannot be compiled throws. `contains` on text matches `%`, `_`
and `` literally, unlike in the content lists.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### table

`string`

### filter

[`FilterGroup`](../interfaces/FilterGroup.md)

### bindings

(`string` \| `number` \| `boolean` \| `null`)[]

### locale?

[`SelectLocale`](../interfaces/SelectLocale.md)

## Returns

`string`
