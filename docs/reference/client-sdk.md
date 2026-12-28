---
title: Client SDK
description: Exports of @beechcms/client, the TypeScript client for the Public API.
type: reference
---

# Client SDK

`@beechcms/client` reads and writes entries through the [Public API](/reference/public-api), verifies webhook signatures, renders rich text and builds media URLs.

<PackageManagerTabs command="@beechcms/client" />

| Entrypoint | Exports |
|---|---|
| `@beechcms/client/browser` | [`createBeechBrowserClient`](#createbeechbrowserclient-config), read only |
| `@beechcms/client/server` | [`createBeechServerClient`](#createbeechserverclient-config), read and write |
| `@beechcms/client/webhooks` | [Webhook signature verification](#webhooks) |
| `@beechcms/client/richtext` | [Rich text rendering](#rich-text) |
| `@beechcms/client` | [Types](#types), [`buildSearchParams`](#buildsearchparams-query), [media helpers](#media-helpers), and the webhook exports |

The package root exports no client.

## Clients

### Keys

| Key | Client option | Allows | Local value |
|---|---|---|---|
| Publishable (`BEECH_PUBLISHABLE_KEY`) | `publishableKey` | Reads | `beech_pk_dev` |
| Secret (`BEECH_SECRET_KEY`) | `secretKey` | Reads and writes | `beech_sk_dev` |

See [Configuration](/reference/configuration) for where to set the keys. The API refuses `beech_sk_dev` outside `ENV=development` with `403` `public-api-dev-secret-key`.

A key does not override the Seed flags: `allowPublicRead` and `allowPublicEdit` apply to both keys. `allowPublicPost` applies to submissions without the secret key only. See the [permission model](/reference/public-api#permission-model).

> [!WARNING]
> Never put the secret key in browser code or in a `NEXT_PUBLIC_`, `VITE_` or `PUBLIC_` variable.

### `createBeechBrowserClient(config)`

```typescript
createBeechBrowserClient<TRegistry = Record<string, unknown>>(
  config: BeechBrowserClientConfig,
): BeechBrowserClient<TRegistry>
```

Returns a client with `collection(seed)`. It has no `create` or `update`.

`TRegistry` maps each Seed slug to a row type. The examples on this page use this client:

```typescript
import { createBeechBrowserClient } from '@beechcms/client/browser'

export type Registry = {
  articles: { id: string; slug: string; title: string; body: unknown; views: number; author_id: string; created_at: number }
}

export const beech = createBeechBrowserClient<Registry>({
  baseUrl: 'http://localhost:8789',
  publishableKey: 'beech_pk_dev',
})
```

### `createBeechServerClient(config)`

```typescript
createBeechServerClient<TRegistry = Record<string, unknown>>(
  config: BeechServerClientConfig,
): BeechServerClient<TRegistry>
```

Same as the browser client, plus [`create` and `update`](#mutations). It has no delete.

```typescript
import { createBeechServerClient } from '@beechcms/client/server'

export const beechAdmin = createBeechServerClient({
  baseUrl: process.env.BEECH_API_URL ?? 'http://localhost:8789',
  secretKey: process.env.BEECH_SECRET_KEY!,
})
```

### Configuration

| Field | Type | Required | Description |
|---|---|---|---|
| `baseUrl` | `string` | Yes | Origin of the Worker, without `/api` |
| `publishableKey` | `string` | Browser client | Sent as `X-API-Key` |
| `secretKey` | `string` | Server client | Sent as `X-API-Key` |
| `fetch` | `typeof fetch` | No | Replaces the global `fetch` |
| `headers` | `Record<string, string> \| Headers` | No | Sent with every request |
| `schemaFingerprint` | `string` | No | Turns on the [schema drift check](#generated-types) |

Both factories throw on invalid configuration:

| Message | Cause |
|---|---|
| `Configuration object is required` | `config` is not an object (`TypeError`) |
| `baseUrl is required and must be a non-empty string` | `baseUrl` is missing or blank |
| `apiKey was removed: pass publishableKey to createBeechBrowserClient` | `config` has an `apiKey` property. The server factory names `secretKey` and `createBeechServerClient` |
| `publishableKey is required and must be a non-empty string` | The key is missing or blank. The server factory names `secretKey` |
| `publishableKey is a secret key (beech_sk_…): secret keys must never reach the browser. Use the publishable key (beech_pk_…).` | A secret key was given to the browser client |

To move a project that still uses `apiKey`, see [moving a 0.10.x project to publishable and secret keys](/build/cli-workflows#moving-a-0-10-x-project-to-publishable-and-secret-keys).

`createBeechClient` exists in both entrypoints as a deprecated alias of that entrypoint's factory.

## Query builder

`collection(seed)` returns a `FluentQuery<TRow>`. The methods change the builder and return it, so use one builder for one query. No request is sent before `list()`, `listAll()`, `first()` or `firstOrError()`.

| Method | Query parameter | Notes |
|---|---|---|
| `.where(filter)` | `filter` | See [filters](#filters) |
| `.logic('AND' \| 'OR')` | `filter.logic` | Joins every condition. Default `AND` |
| `.whereRelation(alias, subquery)` | `filter` | See [relation filters](#relation-filters) |
| `.orderBy(field, 'asc' \| 'desc')` | `orderBy`, `orderDir` | One sort key; a second call replaces it. Default direction `desc` |
| `.search(term)` | `search` | Full-text search on searchable Branches |
| `.select(fields)` | `fields` | Projection |
| `.include(relations)` | `include` | See [relation expansion](#relation-expansion) |
| `.limit(n)` | `limit` | Page size. The API default is 25; the client caps values at 100 |
| `.page(n)` | `page` | Starts at 1 |
| `.latest(n)` | `latest` | The most recently created entries. The API ignores `orderBy`, `limit` and `page` |
| `.lang(code)` | `lang` | See [language](#language) |

```typescript
const result = await beech
  .collection('articles')
  .where({ views: { gte: 100 } })
  .search('edge')
  .orderBy('views')
  .limit(20)
  .list()
```

### Terminal methods

| Method | Returns | When nothing matches |
|---|---|---|
| `.list(options?)` | `BeechListResult<TRow>` | `data: []` |
| `.listAll(options?)` | `BeechListResult<TRow>` | `data: []` |
| `.first(options?)` | `BeechResult<TRow \| null>` | `data: null`, `error: null` |
| `.firstOrError(options?)` | `BeechResult<TRow>` | `error` with `status: 404`, `type: 'not_found'`, `detail: 'No result'` |

`options` is a [`RequestOptions`](#requestoptions). `first()` and `firstOrError()` send `limit=1`. The `not_found` problem is built by the client from an empty `200` response.

```typescript
const { data, error } = await beech.collection('articles').where({ slug: 'hello' }).first()
if (error) throw new Error(error.detail)
console.log(data?.title ?? 'no such article')
```

### `listAll()`

Requests pages of 100, one after the other, until it has every match.

- `limit()` and `page()` are ignored. Every other setting applies to each page.
- A failed page returns its `error` with `data: null`. You do not get a partial list.
- `meta` holds `total`, `returned` and `seed`.
- Pages are offsets: an entry created or deleted during the read can be repeated or skipped.
- After `latest()` it sends the same single request as `list()`.
- The number of requests has no upper bound. Pass an `AbortSignal` to stop it.

```typescript
const all = await beech.collection('articles').orderBy('created_at', 'asc').listAll()
```

### Filters

`.where()` takes a `{ field: comparator }` object. With a typed registry, a field is a key of the row type or one of `id`, `slug`, `status`, `created_at`, `updated_at`.

| Operator | Meaning |
|---|---|
| `eq`, `neq` | Equal, not equal |
| `gt`, `gte`, `lt`, `lte` | Comparisons |
| `contains`, `not_contains` | Substring |
| `starts_with`, `ends_with` | Prefix, suffix |
| `in`, `not_in` | Value in a list |
| `is_empty`, `is_not_empty` | Empty check |
| `has_tag`, `has_any_tag`, `has_all_tags` | Tags |

A plain value means `eq`. Repeated `where()` calls merge the operators of a field.

```typescript
beech.collection('articles').where({ slug: 'hello', views: { gte: 10, lt: 100 } })
```

| Error | Message | When |
|---|---|---|
| `Error` | `Conflicting filter operator '<op>' on field '<field>' with different values` | Thrown by `where()` |
| `TypeError` | `Invalid filter operator '<op>' on field '<field>'` | Thrown by `buildSearchParams()`; rejects the terminal methods before a request is sent |

### Relation filters

`.whereRelation(alias, { where, logic })` keeps the entries whose relation points at an entry that matches `where`. `alias` is a relation Branch; `logic` defaults to `AND`. The field names inside `where` are not checked at compile time.

```typescript
const posts = await beech
  .collection('articles')
  .whereRelation('author_id', { where: { name: 'Ada' } })
  .list()
```

The API answers `400` `invalid-subquery` above these limits:

| Limit | Value |
|---|---|
| Relation filters per request | 2 |
| Conditions in one `where` | 1 to 5 |
| Matching target entries | 200 |
| Matching parent entries | 500 |

Targets are matched among published entries only. See [relation subquery filters](/reference/public-api#relation-subquery-filters).

### Relation expansion

`.include(relations)` returns the related entries under `_includes`, keyed by alias. The field itself keeps the id. With [generated types](#generated-types), `typed` accepts only public relations and types each entry of `_includes`:

```typescript
const post = await typed.collection('articles').include(['category_id']).firstOrError()
const category = post.data?._includes?.category_id
```

On a hand-written row type you declare `_includes` yourself. `include()` then accepts only the names you declare. Without `_includes`, it accepts any name.

The API answers `400` `invalid-include` for more than 3 relations, a nested path such as `category_id.author`, more than 200 distinct targets for one relation, or a relation that is not public. A relation is public when its policy is public and the target Seed has `allowPublicRead`.

### Language

`.lang(code)` returns [localized fields](/features/localization) as plain values in one language. Filters and sort on them compare in that language. `.lang('all')` returns a `{ locale: value }` object for each localized field, which does not match the generated row type.

- A missing translation, or a well-formed code the project does not register, falls back to the default language.
- A malformed code answers `400` `invalid-lang`.
- Without `.lang()`, the API reads `Accept-Language`, then uses the default language.

```typescript
const english = await beech.collection('articles').lang('en').list()
console.log(english.headers?.get('Content-Language'))
```

See [Public API localization](/reference/public-api#localization).

## Mutations

The server client adds two methods to the builder. The API ignores the query settings of the chain.

### `.create(input, options?)`

```typescript
create(input: CreateInput<TRow>, options?: RequestOptions): Promise<BeechResult<TRow>>
```

Sends `POST /api/v1/public/:seed/add`. `data` is the stored entry under the public read rules.

```typescript
const created = await beechAdmin.collection('articles').create({ title: 'Hello', slug: 'hello' })
if (created.error) console.error(created.error.errors ?? created.error.detail)
```

### `.update(id, input, options?)`

```typescript
update(id: string, input: UpdateInput<TRow>, options?: RequestOptions): Promise<BeechResult<TRow>>
```

Sends `PUT /api/v1/public/:seed/edit/:id`.

```typescript
const updated = await beechAdmin
  .collection('articles')
  .update('c7a82e9b-4321-4f8a-92bf-304918239012', { title: 'Hello again' })
```

### Request body

Both methods send `input` as `{ data, slug?, status? }`: `slug` and `status` are lifted out, the other keys go under `data`. An `input` that already has an object under the key `data` is sent unchanged.

- Requests with the secret key need no Time-Trap token.
- The API treats `fax_number`, `website_url`, `middle_name`, `secondary_phone`, `_gotcha` and `honeypot` as bot decoys and refuses a non-empty value with `422` `honeypot-triggered`, also with the secret key. A name the Seed declares as a Branch is not a decoy.
- A localized field takes a plain value (the default language) or a `{ locale: value }` object. Locales you leave out are kept; `{ fr: null }` clears one. `update()` chooses the language of the returned `data` from `Accept-Language`.
- Send back the `_id` of each `repeater` row on update to keep its identity.

## Results

Every terminal method, `create` and `update` resolve to `{ data, error }`. HTTP errors and network failures do not throw.

```typescript
type BeechResult<T> =
  | { data: T; error: null; headers?: Headers }
  | { data: null; error: BeechProblem; headers?: Headers }

type BeechListResult<TRow> =
  | { data: TRow[]; meta: ListMeta; error: null; headers?: Headers }
  | { data: null; meta: null; error: BeechProblem; headers?: Headers }
```

```typescript
const { data, meta, error } = await beech.collection('articles').list()
if (!error) console.log(data.length, meta.total)
```

### `BeechProblem`

```typescript
interface BeechProblem {
  type: string
  title: string
  status: number
  detail: string
  instance?: string
  errors?: { field: string; expected: string; received: string; message: string }[]
}
```

Server problem types are listed in the [error model](/reference/error-model). The client adds these:

| `type` | `title` | `status` | When |
|---|---|---|---|
| `about:blank` | `Network Error` | `0` | `fetch` failed |
| `invalid-response` | `Invalid Response` | The HTTP status | A successful response without a JSON body, often because `baseUrl` points at the Dashboard or another site |
| `schema_drift` | `Stale Types` | `409` | The schema revision differs from `schemaFingerprint` |
| `not_found` | `Not Found` | `404` | `firstOrError()` matched nothing |

## Types

All types in this section are exported by `@beechcms/client`.

### `RequestOptions`

| Field | Type | Description |
|---|---|---|
| `headers` | `Record<string, string> \| Headers` | Added to the request; override the client headers |
| `signal` | `AbortSignal \| null` | Cancels the request |
| `cache` | `'default' \| 'no-store' \| 'reload' \| 'no-cache' \| 'force-cache' \| 'only-if-cached'` | Passed to `fetch` |
| `next` | `{ revalidate?: number \| false; tags?: string[] }` | Passed to `fetch`, for Next.js |

Other keys are passed to `fetch` too. `ListOptions`, the argument of `list()` and `listAll()`, is `RequestOptions` with `validate` forbidden.

```typescript
await beech.collection('articles').list({ signal: AbortSignal.timeout(5000), next: { revalidate: 3600 } })
```

### `buildSearchParams(query)`

```typescript
buildSearchParams(query?: ListQuery<Record<string, unknown>>): URLSearchParams
```

Serializes a `ListQuery` as the builder does. `ListQuery` has `filter`, `logic`, `sort`, `search`, `fields`, `include`, `relationFilters`, `page`, `limit`, `latest` and `lang`.

```typescript
import { buildSearchParams } from '@beechcms/client'

buildSearchParams({ filter: { views: { gte: 100 } }, limit: 10 }).toString()
```

### Other types

| Type | Description |
|---|---|
| `BeechBrowserClient`, `BeechServerClient` | What the factories return |
| `BeechClientBaseConfig`, `BeechBrowserClientConfig`, `BeechServerClientConfig` | [Configuration](#configuration) |
| `FluentQuery` | The query builder |
| `ListMeta` | `{ total, page?, limit?, returned, seed }` |
| `BeechFilterOperator` | The operator names |
| `FieldFilter` | A value, or an object of operators |
| `SystemField` | `'id' \| 'slug' \| 'status' \| 'created_at' \| 'updated_at'` |
| `FilterableField`, `WhereFilter`, `WhereArgument` | Field names and argument of `where()` |
| `CreateInput`, `UpdateInput` | What `create()` and `update()` take. `Partial` of the row for a hand-written type |
| `IncludableRelation`, `RowField` | Names `include()` accepts, and the stored fields of a row |
| `RelationSubquery` | `{ where, logic? }` |
| `Listable`, `Single` | HTTP response bodies of the Public API. The client unwraps them |
| `BrowserContentResource`, `ServerContentResource` | Deprecated and unused |

### Generated types

`npx beech types generate` writes `beech.generated.ts` with `BeechDatabase` and `SCHEMA_FINGERPRINT`. See [CLI workflows](/build/cli-workflows#types-generate).

```typescript
import { createBeechBrowserClient } from '@beechcms/client/browser'
import { SCHEMA_FINGERPRINT, type BeechDatabase } from './beech.generated'

export const typed = createBeechBrowserClient<BeechDatabase>({
  baseUrl: 'http://localhost:8789',
  publishableKey: 'beech_pk_dev',
  schemaFingerprint: SCHEMA_FINGERPRINT,
})
```

The generated types describe what the Public API returns and accepts:

- An empty field of a read row is `null`, not absent. An empty repeater or multiple relation is `[]`. A field hidden from the public is an optional key.
- A `date` field is an ISO string. `created_at` and `updated_at` are numbers.
- `create()` and `update()` take the input types of the Seed: `create()` requires the required fields without a default.
- To clear a field with `update()`, send `null` to an optional field and `[]` to a repeater or multiple relation.
- `include()` accepts only public relations to Seeds with `allowPublicRead`.

With `schemaFingerprint` set, a response whose `X-Schema-Revision` header differs becomes a `schema_drift` error. The check does not run in a browser on another origin, because the API does not expose that header through CORS.

## Media helpers

### `media(keyOrUrl, options)`

```typescript
media(keyOrUrl: string, options: MediaOptions): string
```

Returns the URL of an image preset. `keyOrUrl` is a storage key or a `/api/media/` URL.

| Option | Type | Default | Description |
|---|---|---|---|
| `preset` | `string` | Required | See [Media engine](/reference/media-engine) |
| `format` | `'original' \| 'webp' \| 'jpeg'` | `'original'` | Output format |
| `quality` | `'low' \| 'medium' \| 'high'` | `'medium'` | Output quality |
| `baseUrl` | `string` | Root-relative URL | Used only when `keyOrUrl` is a storage key |

The existing query and hash are dropped, except the `kid`, `exp` and `sig` grant of a private file.

| `TypeError` message | Cause |
|---|---|
| `media(): preset is required` | No preset |
| `media(): keyOrUrl is empty` | Empty key |
| `media(): "<url>" is not a /api/media/ URL; only the BeechCMS media route transforms images` | A URL outside the media route |

```typescript
import { media } from '@beechcms/client'

media('1717000000-a1b2c3d4-photo.jpg', { preset: 'card', format: 'webp' })
// '/api/media/1717000000-a1b2c3d4-photo.jpg?preset=card&format=webp'
```

### `mediaSrcSet(keyOrUrl, presets, options?)`

```typescript
mediaSrcSet(keyOrUrl: string, presets: readonly MediaScalePreset[], options?: MediaUrlOptions): string
```

Returns a `srcset` value from width presets (`w-<width>`), sorted and without duplicates. It throws `TypeError` for an empty list or a preset that is not a width preset.

```typescript
import { mediaSrcSet } from '@beechcms/client'

mediaSrcSet('1717000000-a1b2c3d4-photo.jpg', ['w-640', 'w-1280'])
```

The types `MediaFormat`, `MediaQuality`, `MediaScalePreset`, `MediaOptions` and `MediaUrlOptions` are exported too.

## Rich text

Exports of `@beechcms/client/richtext`. They accept a TipTap document or the envelope `{ schemaVersion: 1, doc }`.

| Export | Signature | Description |
|---|---|---|
| `renderRichText` | `(value: unknown) => string` | HTML. Returns `''` for anything that is not a document, including HTML strings |
| `renderRichTextHtml` | | Alias of `renderRichText` |
| `richTextToPlainText` | `(value: unknown) => string` | Text, one line per block |
| `extractPlainText` | | Alias of `richTextToPlainText` |
| `normalizeRichtextDocument` | `(value: unknown) => TipTapDoc \| null` | Unwraps the envelope |
| `escapeHtml` | `(str: string) => string` | Escapes `&`, `<`, `>`, `"`, `'` |
| `stripControlChars` | `(str: string) => string` | Removes control characters except tab and line breaks |
| `isSafeUrl` | `(raw: unknown) => boolean` | `true` for `http`, `https`, `mailto`, `tel` and relative URLs |
| `RICHTEXT_SCHEMA_VERSION` | `1` | Envelope version |

The types `TipTapDoc`, `TipTapNode`, `TipTapMark`, `TipTapMarkType` and `RichtextEnvelopeV1` are exported too.

`renderRichText` escapes text, drops links and images whose URL fails `isSafeUrl`, and skips unknown node types with a `console.warn`.

```typescript
import { renderRichText, richTextToPlainText } from '@beechcms/client/richtext'

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] }

renderRichText(doc) // '<p>Hi</p>'
richTextToPlainText(doc) // 'Hi'
```

## Webhooks

Exports of `@beechcms/client/webhooks`, used to check the `X-BeechCMS-Signature` header. The package root exports them too. For the procedure, see [Verify webhook signatures](/build/verify-webhooks).

### Signature format

```text
t=<unix_seconds>,v1=<hex_hmac_sha256>
```

The HMAC-SHA256 covers `<t>.<raw_body>`. If the header holds several `v1` values, one match is enough.

### `constructWebhookEvent<T>(options)`

Verifies the signature and returns the body parsed as JSON.

```typescript
constructWebhookEvent<T = Record<string, unknown>>(
  options: ConstructWebhookEventOptions,
): Promise<T>
```

`T` is a type assertion. The function does not validate the shape of the body.

| Error | Message | Cause |
|---|---|---|
| `WebhookVerificationError` | `Options object must be provided` | `options` is not an object |
| `WebhookVerificationError` | `Webhook payload must be a non-empty string` | `payload` is empty or not a string |
| `WebhookVerificationError` | `Webhook signature is missing or empty` | `signature` is absent or blank |
| `WebhookVerificationError` | `Webhook secret is missing or empty` | `secret` is absent or blank |
| `WebhookVerificationError` | `Webhook signature verification failed` | Malformed header, wrong signature, or timestamp out of tolerance |
| `SyntaxError` | Set by the runtime | The body passed verification but is not JSON |

A `GET` webhook has no body and signs the empty string. Verify it with `verifyBeechWebhookSignature`.

### `verifyBeechWebhookSignature(options)`

Returns `true` if the signature is valid. Invalid input returns `false` and does not throw.

```typescript
verifyBeechWebhookSignature(
  options: VerifyWebhookSignatureOptions,
): Promise<boolean>
```

### Options

Both functions take the same fields.

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `payload` | `string` | Yes | | Raw request body |
| `signature` | `string \| null \| undefined` | Yes | | Value of the signature header |
| `secret` | `string` | Yes | | Value of `WEBHOOK_SECRET` on the CMS Worker |
| `toleranceSeconds` | `number \| null` | No | `300` | Maximum difference between `t` and now, past or future. `null` disables the check |
| `nowSeconds` | `number` | No | Current time | Current Unix time, for tests |

A negative or non-finite `toleranceSeconds` fails the verification.

### Constants

| Name | Value |
|---|---|
| `BEECH_SIGNATURE_HEADER` | `'x-beechcms-signature'` |
| `DEFAULT_WEBHOOK_TOLERANCE_SECONDS` | `300` |

### `WebhookVerificationError`

Extends `Error`. Its `name` is `'WebhookVerificationError'`.
