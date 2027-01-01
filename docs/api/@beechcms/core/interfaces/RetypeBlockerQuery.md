[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / RetypeBlockerQuery

# Interface: RetypeBlockerQuery

A query for the entries that stop a retype. Rows are `{ id, total }`: at most [RETYPE\_BLOCKER\_LIMIT](../variables/RETYPE_BLOCKER_LIMIT.md), out of `total`.

## Properties

### reason

> **reason**: `"value"` \| `"duplicate"`

`value`: the new type cannot hold it. `duplicate`: it would equal the value of another entry of a unique field.

***

### sql

> **sql**: `string`

***

### table

> **table**: `"drafts"` \| `"live"`
