[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / RetypeBlockers

# Interface: RetypeBlockers

Entries whose value stops a retype.

## Extends

- `Pick`&lt;[`RetypeBlockerQuery`](RetypeBlockerQuery.md), `"reason"` \| `"table"`&gt;

## Properties

### ids

> **ids**: `string`[]

The first entry ids.

***

### reason

> **reason**: `"value"` \| `"duplicate"`

`value`: the new type cannot hold it. `duplicate`: it would equal the value of another entry of a unique field.

#### Inherited from

[`RetypeBlockerQuery`](RetypeBlockerQuery.md).[`reason`](RetypeBlockerQuery.md#reason)

***

### table

> **table**: `"drafts"` \| `"live"`

#### Inherited from

[`RetypeBlockerQuery`](RetypeBlockerQuery.md).[`table`](RetypeBlockerQuery.md#table)

***

### total

> **total**: `number`

How many entries there are in all.
