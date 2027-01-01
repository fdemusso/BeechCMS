[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / blindIndexOwner

# Function: blindIndexOwner()

> **blindIndexOwner**(`seed`, `column`): [`Branch`](../interfaces/Branch.md) \| `undefined`

The encrypted field whose blind index column is called `column`, if any. SQLite ignores the case of a name,
so `Email_bidx` is the same column as `email_bidx`.

## Parameters

### seed

`Pick`&lt;[`Seed`](../interfaces/Seed.md), `"branches"`&gt;

### column

`string`

## Returns

[`Branch`](../interfaces/Branch.md) \| `undefined`
