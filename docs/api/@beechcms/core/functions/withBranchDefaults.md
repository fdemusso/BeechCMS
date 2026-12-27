[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / withBranchDefaults

# Function: withBranchDefaults()

> **withBranchDefaults**(`branches`, `payload`): `Record`&lt;`string`, `unknown`&gt;

Fills the fields a create payload does not name with their declared `default`. A key that is present is
never replaced, so an explicit `null` or `''` stays what the caller sent.

## Parameters

### branches

readonly [`Branch`](../interfaces/Branch.md)[]

### payload

`Record`&lt;`string`, `unknown`&gt;

## Returns

`Record`&lt;`string`, `unknown`&gt;
