[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / mediaPublicationNarrowed

# Function: mediaPublicationNarrowed()

> **mediaPublicationNarrowed**(`previous`, `next`): `boolean`

True when moving from the `previous` to the `next` signature can make a public file private: a branch stopped
being public, or unpublished entries stopped counting. Such a change must drop the seed's public references at
once instead of waiting for the recompute.

## Parameters

### previous

`string`

### next

`string`

## Returns

`boolean`
