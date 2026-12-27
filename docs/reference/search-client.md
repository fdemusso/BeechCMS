---
title: Search client
description: Exports of @beechcms/search-client, the browser client for the public search index.
type: reference
---

# Search client

`@beechcms/search-client` downloads the search index of one Seed and searches it in the browser. For the concepts, see [Search](/features/search).

<PackageManagerTabs command="@beechcms/search-client" />

## Requirements and limits

- The Seed has `allowPublicRead`.
- The Worker has the `AI` and `SEARCH_R2` bindings, which a new project does not have. See [Add search to your site](/build/add-search#hybrid-search).
- Ranking by meaning needs a version later than 0.4.1. Earlier versions do not read the answer of the embed endpoint and rank by text match only.
- For a page on another origin, list that origin in `CORS_ORIGINS` and run the Worker on 0.13.3 or later. Earlier versions refuse `If-None-Match`, which `loadIndex` sends once the vectors file is cached.

## `createBeechSearchClient(apiOrigin, options?)`

```typescript
createBeechSearchClient(apiOrigin: string, options?: SearchClientOptions): SearchClient
```

Same as `new SearchClient(apiOrigin, options)`. It throws `Error` if `publishableKey` starts with `beech_sk_`.

```typescript
import { createBeechSearchClient } from '@beechcms/search-client'

export const search = createBeechSearchClient('http://localhost:8789', {
  publishableKey: 'beech_pk_dev',
  onEmbedError: (error) => console.warn(error.status, error.message),
})
```

### `SearchClientOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `publishableKey` | `string` | | Sent as `X-API-Key`. The search routes require a key |
| `debounceMs` | `number` | `250` | Delay of `search()` |
| `dimensions` | `number` | `384` | Vector size; must match the manifest |
| `onEmbedError` | `(error: SearchEmbedError) => void` | | Called when the embed request fails or answers without a usable vector. Without it, only `401` and `403` are logged |

## `SearchClient`

### `loadIndex(manifestUrl, vectorsUrl)`

```typescript
loadIndex(manifestUrl: string, vectorsUrl: string): Promise<void>
```

Downloads both files and keeps them in memory. The vectors file is cached with the Cache API, or IndexedDB where that is missing. The key header is sent to both URLs, also when they point elsewhere.

| Route on the Worker | Content |
|---|---|
| `GET /api/v1/public/search/index/:seed/manifest.json` | Model, dimensions, fingerprint and records (`id`, `title`) |
| `GET /api/v1/public/search/index/:seed/vectors.bin` | Vectors |

Both routes answer `404` if the Seed is not publicly readable or has no index.

| `Error` message | Cause |
|---|---|
| `Failed to load manifest: <url> answered <status>` | Manifest request failed |
| `Invalid dimensions: expected <n>, got <n> from <url>` | `dimensions` does not match |
| `Failed to fetch <url>: <status>` | Vectors request failed |
| `Vector array size mismatch: expected <n> values, got <n> from <url>` | Files do not belong together |

```typescript
const base = 'http://localhost:8789/api/v1/public/search/index/posts'
await search.loadIndex(`${base}/manifest.json`, `${base}/vectors.bin`)
```

### `search(query, limit?)`

```typescript
search(query: string, limit?: number): Promise<SearchResult[]>
```

`limit` defaults to `10`. It scores the records by text match, requests `GET /api/v1/public/search/embed?q=…` for the semantic score, and merges the two rankings with reciprocal rank fusion. The endpoint accepts up to 150 characters.

It rejects with `Index not loaded` before `loadIndex` has succeeded. A call replaced by a newer one within `debounceMs` resolves to an empty array.

```typescript
const results = await search.search('deploy', 5)
results.forEach(({ record, score }) => console.log(record.title, score))
```

## `isSupersededSearch(results)`

```typescript
isSupersededSearch(results: SearchResult[]): boolean
```

`true` for the empty array of a replaced call. Skip it, or the list flashes empty while the user types.

```typescript
import { isSupersededSearch } from '@beechcms/search-client'

async function onInput(query: string) {
  const results = await search.search(query)
  if (!isSupersededSearch(results)) console.log(results)
}
```

## Utilities

### `fetchWithCache(url, etag?, headers?)`

```typescript
fetchWithCache(url: string, etag?: string, headers?: HeadersInit): Promise<ArrayBuffer>
```

Fetches a binary file, sends `If-None-Match` when it has a cached copy, and returns the copy on `304`. It throws `Failed to fetch <url>: <status>` on other errors.

```typescript
import { fetchWithCache } from '@beechcms/search-client'

const buffer = await fetchWithCache('https://cdn.example.com/vectors.bin')
```

### `dotProduct(a, b)` and `cosineSimilarity(a, b)`

```typescript
import { dotProduct } from '@beechcms/search-client'

dotProduct(a: Float32Array, b: Float32Array): number
cosineSimilarity(a: Float32Array, b: Float32Array): number
```

Both compare up to the length of the shorter array. `cosineSimilarity` returns `0` for a zero vector.

```typescript
import { dotProduct } from '@beechcms/search-client'

dotProduct(new Float32Array([1, 2]), new Float32Array([3, 4])) // 11
```

## Types

| Type | Fields |
|---|---|
| `IndexManifest` | `model`, `dimensions`, `fingerprint`, `records` |
| `IndexManifestRecord` | `id`, `title`, other keys |
| `SearchResult` | `record`, `score` |
| `SearchEmbedError` | `status` (`0` for a failed request), `message` |
| `SearchClientOptions` | See [options](#searchclientoptions) |
