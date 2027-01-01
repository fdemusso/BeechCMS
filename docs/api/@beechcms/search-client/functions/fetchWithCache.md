[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/search-client](../index.md) / fetchWithCache

# Function: fetchWithCache()

> **fetchWithCache**(`url`, `etag?`, `headers?`): `Promise`&lt;`ArrayBuffer`&gt;

Returns the index at `url`, from the browser cache when the server answers `304`. The cache only
saves bandwidth: when the browser refuses it, the index is downloaded and returned all the same.

`etag` is the version the caller expects, and a cached copy of any other version is not used.
`headers` are sent on every request (e.g. `X-API-Key` for the Worker-served index).

## Parameters

### url

`string`

### etag?

`string`

### headers?

`HeadersInit`

## Returns

`Promise`&lt;`ArrayBuffer`&gt;
