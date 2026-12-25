[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / media

# Function: media()

> **media**(`keyOrUrl`, `options`): `string`

Canonical URL of a preset variant. The existing query and hash on `keyOrUrl` are discarded, except the read
grant of a private file (`kid`, `exp`, `sig`), which is kept so the variant stays readable.

## Parameters

### keyOrUrl

`string`

### options

[`MediaOptions`](../interfaces/MediaOptions.md)

## Returns

`string`
