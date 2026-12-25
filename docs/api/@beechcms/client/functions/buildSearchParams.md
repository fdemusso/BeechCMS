[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / buildSearchParams

# Function: buildSearchParams()

> **buildSearchParams**(`query?`): `URLSearchParams`

`{ status:'published', price:{ gt:10 } } → { where:[{field,op,value}], logic }`.
Throws `TypeError` synchronously when a filter contains an unknown operator.

## Parameters

### query?

[`ListQuery`](../interfaces/ListQuery.md)&lt;`Record`&lt;`string`, `unknown`&gt;&gt; = `{}`

## Returns

`URLSearchParams`
