[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / mediaPublicationSignature

# Function: mediaPublicationSignature()

> **mediaPublicationSignature**(`seed`, `options`): `string`

What makes the files of `seed` public, as a comparable string: which entries count (published only, or any)
and the sorted aliases of its public media branches. Empty when the seed has none. The reference index stores
it per seed and recomputes the seed whenever it changes.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### options

[`MediaPublicationOptions`](../interfaces/MediaPublicationOptions.md)

## Returns

`string`
