[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / mediaUsageToken

# Function: mediaUsageToken()

> **mediaUsageToken**(`references`, `keys`): `Promise`&lt;`string`&gt;

Digest of the references of every key in `keys` that has any, in `references`. Order of `keys` and of the
references does not matter; fields do not count (moving a file between fields of the same entry breaks nothing new).

## Parameters

### references

`ReadonlyMap`&lt;`string`, readonly [`MediaReference`](../type-aliases/MediaReference.md)[]&gt;

### keys

readonly `string`[]

## Returns

`Promise`&lt;`string`&gt;
