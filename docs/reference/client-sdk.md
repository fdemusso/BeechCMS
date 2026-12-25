---
title: Client SDK
group: Official SDKs
category: Client SDK
---

# Client SDK

`@beechcms/client` is the official TypeScript SDK for fetching, querying, and managing BeechCMS content across any JavaScript runtime (Next.js Server Components, Astro, Remix, Nuxt, Node.js, Cloudflare Workers, and mobile apps).

To ensure zero bundle bloat and eliminate frontend credential leakage, the SDK implements **architectural submodule segregation** into dedicated, purpose-built subpaths:

Every read goes through one entry point — `client.collection(seed)` — which returns a **typed fluent query builder** that compiles to the documented [Public REST API](/reference/public-api) query string. There is no second query language: `.where()`, `.orderBy()`, `.include()` and friends serialize into the same `filter`, `orderBy`, `include` parameters you could type by hand.

- **`@beechcms/client/browser`**: Safe read-only client for client-side and browser environments. Mutation methods (`create`, `update`) are physically omitted from both types and bundle runtime.
- **`@beechcms/client/server`**: Read and write client with mutation operations (`create`, `update`) merged onto the same fluent builder, secret-key authentication, and advanced fetch options (`next` cache tags, revalidation, AbortSignal). Deletion is intentionally omitted from public client scopes.
- **`@beechcms/client/webhooks`**: Dedicated, zero-dependency submodule for HMAC-SHA256 signature verification (`verifyBeechWebhookSignature`), error handling (`WebhookVerificationError`), and strongly typed event deserialization (`constructWebhookEvent<T>`).
- **`@beechcms/client/richtext`**: Isomorphic, zero-dependency TipTap AST HTML renderer (`renderRichText` / `renderRichTextHtml`), plain-text extractor (`richTextToPlainText` / `extractPlainText`), and AST normalizer/sanitizer utilities (`normalizeRichtextDocument`, `escapeHtml`, `isSafeUrl`).
- **`@beechcms/client`**: Root entrypoint exporting shared contracts, TypeScript types (`BeechResult`, `BeechListResult`, `BeechProblem`, `ListQuery`, `ListMeta`, `RequestOptions`, `ListOptions`, `BeechClientBaseConfig`, `BeechBrowserClientConfig`, `BeechServerClientConfig`), query serializer (`buildSearchParams`), canonical media URL builders (`media`, `mediaSrcSet`), and re-exporting webhook signature utilities.

---

## Installation

```bash
pnpm add @beechcms/client
# or
npm install @beechcms/client
```

---

## Architecture & Submodule Overview

| Entrypoint | Primary Purpose | Environment | Exposed Operations / Utilities |
| :--- | :--- | :--- | :--- |
| **`@beechcms/client/browser`** | Read-Only Client | Browsers, SPAs, Client Components, Mobile | `createBeechBrowserClient()`, `collection()` → `.list()` / `.listAll()` / `.first()` / `.firstOrError()` *(no mutation methods)* |
| **`@beechcms/client/server`** | Read & Write Client | Node.js, Next.js Server Components, Workers | `createBeechServerClient()`, `collection()` → `.list()` / `.listAll()` / `.first()` / `.firstOrError()` / `.create()` / `.update()` |
| **`@beechcms/client/webhooks`** | Webhook Verification | Node.js, Edge Runtimes, Serverless | `verifyBeechWebhookSignature()`, `constructWebhookEvent<T>()`, `WebhookVerificationError`, `BEECH_SIGNATURE_HEADER` |
| **`@beechcms/client/richtext`** | TipTap AST Rendering | Universal (Node, Edge, Browser) | `renderRichText()`, `renderRichTextHtml()`, `richTextToPlainText()`, `extractPlainText()`, `normalizeRichtextDocument()`, `escapeHtml()`, `isSafeUrl()` |
| **`@beechcms/client`** | Core Types & Contracts | Universal | `buildSearchParams()`, `media()`, `mediaSrcSet()`, `BeechResult<T>`, `BeechListResult<T>`, `BeechProblem`, `RequestOptions`, `ListQuery`, `ListMeta`, Webhook utilities |

::: tip Which entrypoint?
The package root exports no client on purpose: the read-only and the read-and-write clients live in separate entrypoints so a secret key never ends up in a browser bundle. Import `createBeechBrowserClient` from `@beechcms/client/browser` or `createBeechServerClient` from `@beechcms/client/server`. The generic `createBeechClient` alias exists in both and is deprecated, because it means a different client in each.
:::

---

## Keys and roles

| Key | Client option | Allows | Configured in | Local value | Use from |
| --- | --- | --- | --- | --- | --- |
| Publishable | `publishableKey` | `GET` / `HEAD` / `OPTIONS` reads | `wrangler.jsonc` `vars` (committed) as `BEECH_PUBLISHABLE_KEY` | `beech_pk_dev` | Browser and server |
| Secret | `secretKey` | Reads and writes | `.dev.vars` locally as `BEECH_SECRET_KEY`; `npx wrangler secret put BEECH_SECRET_KEY` in production with a generated `beech_sk_live_…` value | `beech_sk_dev` | Server only |

The key authenticates and the seed authorizes: `allowPublicRead` / `allowPublicEdit` still apply to both keys. `allowPublicPost` gates anonymous form submissions only: the secret key creates entries without it. See the [permission model](/reference/public-api#permission-model).

A new project serves `beech_pk_dev` in production too, unless you change `BEECH_PUBLISHABLE_KEY`. This is safe because the key is read-only.

Server code that only reads can use the browser client with the publishable key.

> [!WARNING]
> Never pass the secret key to browser code or to a `NEXT_PUBLIC_` / `VITE_` / `PUBLIC_` variable. `createBeechBrowserClient` throws when `publishableKey` starts with `beech_sk_`, and the browser client has no `create` / `update` (a compile-time error). The API refuses `beech_sk_dev` outside `ENV=development` (403 `public-api-dev-secret-key`).

### Migrating from `apiKey`

`apiKey` was removed. Passing it throws `apiKey was removed: pass publishableKey to createBeechBrowserClient` (or `secretKey` / `createBeechServerClient`). For the Worker side, see [moving a 0.10.x project to publishable and secret keys](/build/cli-workflows#moving-a-0-10-x-project-to-publishable-and-secret-keys).

---

## Result Shape

Every call resolves to `{ data, error }`, the same envelope as Supabase. `data` holds the thing you asked for, not a wrapper around it, so there is no `result.data.data`.

| Call | `data` on success | `meta` on success | Nothing matched |
| :--- | :--- | :--- | :--- |
| `.list()` | `Row[]` | `ListMeta` (`total`, `page`, `limit`, `returned`, `seed`) | `data: []`, `error: null` |
| `.first()` | `Row \| null` | none | `data: null`, `error: null` |
| `.firstOrError()` | `Row` | none | `data: null`, `error:` a `404` `not_found` problem |
| `.create()` / `.update()` | the stored `Row` | none | n/a |

On failure `data` is `null` (and `meta` is `null` for `.list()`) and `error` is a [`BeechProblem`](#result-handling-rfc-9457-problem-details). Exactly one of `data` and `error` is set, except for `.first()` with no match, where both are `null`.

```typescript
const { data: posts, meta, error } = await beech.collection('articles').list()

if (error) {
  console.error(error.status, error.detail)
} else {
  console.log(`${posts.length} of ${meta.total} articles`) // posts: Article[], meta: ListMeta
}
```

`.first()` treats "no match" as a normal answer, as Prisma's `findFirst` and Supabase's `maybeSingle()` do. Use `.firstOrError()` when a missing entry is a failure, for example a page that must render a 404:

```typescript
const { data: article, error } = await beech.collection('articles').where({ slug }).firstOrError()

if (error?.status === 404) notFound()      // no entry with that slug
if (error) throw new Error(error.detail)   // transport, authorization, schema drift
article.title                              // Article, never null here
```

> [!NOTE]
> The `404` from `.firstOrError()` is raised by the client when the list comes back empty. The server answered `200`. A `404` from the server itself, for example an unknown seed, also arrives in `error` with `status: 404`; the client-raised one carries `detail: 'No result'`.

### Migrating from 0.11

Results were `{ data: { data, meta }, error }`. They are now `{ data, meta, error }` for lists and `{ data, error }` for everything else.

| Before (0.11) | Now |
| :--- | :--- |
| `result.data.data` after `.list()` | `result.data` |
| `result.data.meta` after `.list()` | `result.meta` |
| `result.data.data` after `.first()`, `.create()` or `.update()` | `result.data` |
| `result.data.meta.seed` after a single read or a write | removed: you passed the seed to `collection()` |
| `.first()` with no match: `error` is a `404` `not_found` problem | `data: null`, `error: null`. Use `.firstOrError()` to keep the `404` |
| `BeechResult<Listable<T>>` | `BeechListResult<T>` |
| `BeechResult<Single<T>>` | `BeechResult<T>` (or `BeechResult<T \| null>` for `.first()`) |

`Listable<T>` and `Single<T>` still exist, but they describe the HTTP body of the [Public API](/reference/public-api), not what the client returns. The HTTP API itself did not change.

---

## Browser Client (`@beechcms/client/browser`)

The browser entrypoint is strictly read-only. It is designed for client-side web applications where the publishable key is safe to expose, but mutation endpoints and write credentials must **never** be bundled.

### Quick Start

```typescript
import { createBeechBrowserClient } from '@beechcms/client/browser'

export const beech = createBeechBrowserClient({
  baseUrl: process.env.NEXT_PUBLIC_BEECH_API_URL || 'https://api.yourdomain.com',
  publishableKey: process.env.NEXT_PUBLIC_BEECH_PUBLISHABLE_KEY!,
})
```

> [!NOTE]
> `baseUrl` and `publishableKey` are required non-empty strings. Omitting one, passing `apiKey`, or passing a `beech_sk_` value throws when the client is created.

### 1. List Entries with Filters & Pagination

```typescript
// Fetch published articles in descending chronological order
const result = await beech
  .collection('articles')
  .where({ status: 'published', category: 'technology' })
  .orderBy('created_at', 'desc')
  .limit(10)
  .page(1)
  .list()

if (!result.error) {
  const { data: posts, meta } = result
  console.log(`Loaded ${posts.length} of ${meta.total} posts:`, posts)
} else {
  // Normalized RFC 9457 problem details
  console.error(`Error (${result.error.status}): ${result.error.title} - ${result.error.detail}`)
}
```

### 2. Fetch a Single Entry by Slug or ID

`.first()` applies `limit=1` and resolves the row itself, or `null` when nothing matches:

```typescript
// Lookup by URL slug
const slugResult = await beech.collection('articles').where({ slug: 'spring-release' }).first()

// Lookup by UUID
const idResult = await beech
  .collection('articles')
  .where({ id: 'c7a82e9b-4321-4f8a-92bf-304918239012' })
  .first()

if (slugResult.error) {
  console.error(slugResult.error.detail)   // transport, authorization or validation failure
} else if (slugResult.data === null) {
  console.log('No article with that slug')  // not an error
} else {
  console.log(slugResult.data.title, slugResult.data.body)
}
```

> [!IMPORTANT]
> An empty result is **not** an error: `.first()` returns `data: null` with `error: null`. Use `.firstOrError()` when a missing entry should be a `404` `BeechProblem` with `type: 'not_found'`: see [Result Shape](#result-shape).

---

## Fluent Query Builder

`collection(seed)` returns a `FluentQuery<TRow>`. Every method returns the same builder (chainable, mutating — one builder is one query), and nothing is sent until `.list()`, `.listAll()`, `.first()` or `.firstOrError()` is awaited.

### Method reference

| Method | Compiles to | Notes |
| :--- | :--- | :--- |
| `.where(filter)` | `filter` (JSON `{logic, where[]}`) | Repeated calls merge per operator on each field; conflicting values for the same operator throw `Error` synchronously |
| `.logic('AND' \| 'OR')` | `filter.logic` | Combines every condition in the chain. Default `AND` |
| `.whereRelation(alias, subquery)` | nested `in` condition inside `filter` | Filters through a relation target — see below |
| `.orderBy(field, 'asc' \| 'desc')` | `orderBy` + `orderDir` | Single sort key; a second call **replaces** the first. Direction defaults to `desc` |
| `.search(term)` | `search` | Full-text search across searchable branches |
| `.select(fields)` | `fields` | Projection; typed against `keyof TRow` |
| `.include(relations)` | `include` | Relation expansion, depth 1, max 3 branches |
| `.limit(n)` | `limit` | Page size. A value above `100` is capped to `100` |
| `.page(n)` | `page` | 1-based |
| `.latest(n)` | `latest` | The `n` most recently created entries, at most `100`. The server ignores `orderBy`, `limit` and `page` |
| `.lang(code)` | `lang` | Response language for localized fields — a locale code or `'all'`. See [Localization](#localization-lang) |
| `.list(options?)` | `GET /api/v1/public/:seed` | Resolves `BeechListResult<TRow>`: rows at `data`, pagination at `meta` |
| `.listAll(options?)` | one `GET` per page of 100 | Resolves `BeechListResult<TRow>` with every matching row — see [Reading every page](#reading-every-page-listall) |
| `.first(options?)` | same, with `limit=1` | Resolves `BeechResult<TRow \| null>`: `null` when nothing matches |
| `.firstOrError(options?)` | same, with `limit=1` | Resolves `BeechResult<TRow>`: a `404` `not_found` problem in `error` when nothing matches |
| `.build()` | — | Returns the `URLSearchParams` without issuing a request. Useful for debugging and cache keys |

```typescript
// Inspect exactly what the chain sends — no request is made
const params = beech.collection('articles').where({ views: { gte: 100 } }).orderBy('views').build()
console.log(params.toString())
// filter=%7B%22logic%22%3A%22AND%22%2C%22where%22%3A%5B...&orderBy=views&orderDir=desc
```

### Reading every page (`.listAll()`)

One request returns at most 100 entries, also with a larger `.limit()`. `.listAll()` requests pages of 100, one after the other, until it holds every match:

```typescript
const { data, meta, error } = await beech
  .collection('articles')
  .where({ status: 'published' })
  .orderBy('created_at', 'asc')
  .listAll()

if (error) throw new Error(error.detail)
console.log(data.length, meta.total)
```

- `.limit()` and `.page()` are ignored. Filters, sort, `select`, `include` and `lang` apply to every page, and `options` to every request.
- If a page fails, the result carries its `error`, with `data: null`: you never get a partial list.
- `meta` holds `total`, `returned` (the rows collected) and `seed`, without `page` and `limit`.
- Pages are offsets: an entry created or deleted while reading can be repeated or skipped. Sorting by `created_at` ascending puts new entries at the end.
- After `.latest(n)` it makes the same single request as `.list()`.
- There is no upper bound on the number of requests. On a large seed, use `.page()` and `.limit()`, or pass an `AbortSignal`.

### Supported Filter Operators

`.where()` accepts a `{ field: comparator }` map. With a typed registry, a field name must be a key of the row or a system column (`id`, `slug`, `status`, `created_at`, `updated_at`); an unknown name is a compile error. Comparators support the following operators:

| Operator | Description | Example |
| :--- | :--- | :--- |
| `eq` / `neq` | Equal / Not equal | `{ status: { eq: 'published' } }` |
| `gt` / `gte` | Greater than / Greater than or equal | `{ views: { gte: 100 } }` |
| `lt` / `lte` | Less than / Less than or equal | `{ price: { lte: 50 } }` |
| `contains` / `not_contains` | Substring match | `{ title: { contains: 'Release' } }` |
| `starts_with` / `ends_with` | String prefix / suffix | `{ slug: { starts_with: 'guide-' } }` |
| `in` / `not_in` | Set inclusion | `{ category: { in: ['news', 'updates'] } }` |
| `is_empty` / `is_not_empty` | Null or empty check | `{ coverImage: { is_not_empty: true } }` |
| `has_tag` / `has_any_tag` / `has_all_tags` | Tag containment | `{ tags: { has_any_tag: ['typescript', 'api'] } }` |

> [!TIP]
> **Scalar Equality Shorthand:** For simple equality filters, you can pass scalar values directly (e.g. `{ status: 'published' }` is automatically expanded to `{ status: { eq: 'published' } }` by the query builder).

An invalid operator (`{ price: { bogus: 1 } }`) throws a `TypeError` at query serialization time — synchronously from `.build()` / `buildSearchParams()`, and as a rejected `Promise` from `.list()` / `.first()` / `.firstOrError()` — before any request leaves the process.

```typescript
// Combine several axes in one chain
const result = await beech
  .collection('articles')
  .where({ views: { gte: 100 }, tags: { has_any_tag: ['typescript', 'api'] } })
  .search('edge rendering')
  .select(['id', 'title', 'slug', 'views'])
  .orderBy('views', 'desc')
  .limit(20)
  .list()
```

### Relation Expansion (`.include()`)

`.include()` asks the server to resolve related entries in the same round trip, removing the N+1 follow-up requests. Expanded targets arrive under `_includes` on each entry, keyed by relation alias — the raw foreign-key value stays untouched at the root:

```typescript
const result = await beech
  .collection('posts')
  .where({ slug: 'my-first-post' })
  .include(['category_id', 'related_posts'])
  .firstOrError()

if (!result.error) {
  const post = result.data as Post & {
    _includes?: { category_id?: Category; related_posts?: Post[] }
  }

  post.category_id           // ' 8a01f92e-…' — the raw id, always present
  post._includes?.category_id?.name   // 'Technology' — the expanded target
}
```

Server-side limits (enforced, not clamped silently):

- **Depth 1 only** — `include(['category_id.author'])` is refused with `400 invalid-include`.
- **Max 3 branches** per request.
- **Public policy gate** — a branch expands only if its resolved policy is public *and* the target seed sets `allowPublicRead: true`. Expansion never widens what an API key may read.
- Works alongside `.select()`: omitting the foreign key from the projection still populates `_includes`.

`_includes` is not yet part of the generated row types; cast or extend the row type as shown until the schema generator publishes the relation → target map.

### Localization (`.lang()`)

For seeds with [localized fields](/features/localization), `.lang(code)` picks the response language. Localized fields then come back as **plain values** in that language, and `.where()` / `.orderBy()` on them compare in it:

```typescript
const result = await beech
  .collection('products')
  .where({ slug: 'trail-shoe' })
  .lang('en')
  .firstOrError()

if (!result.error) {
  result.data.name // 'Trail shoe' — or the default-locale value if no English translation exists
}
```

- **Fallback, not failure.** A missing translation falls back to the project default locale (then to any stored translation). A well-formed code the project does not register falls back the same way, so a stale `.lang('fr')` keeps rendering. A **malformed** code (`.lang('english')`) resolves to a `400 invalid-lang` problem.
- **Without `.lang()`** the server negotiates from `Accept-Language`, then the default locale. In the browser, `fetch` sends the visitor's `Accept-Language` automatically; on the server, forward it with `RequestOptions.headers`.
- **Which language was served?** Single-language responses carry `Content-Language`. `.list()` results expose it on `result.headers?.get('Content-Language')`.
- **Every language.** `.lang('all')` returns each localized field as a `{ locale: value }` dictionary. Generated row types describe the single-language shape (`string` for a localized `text` field), so cast the row when you use `'all'`.

```typescript
// Server-side rendering: follow the visitor's browser language
const list = await beechAdmin
  .collection('products')
  .limit(20)
  .list({ headers: { 'Accept-Language': request.headers.get('Accept-Language') ?? '' } })

// Build a language switcher from every translation
const all = await beech.collection('products').where({ slug: 'trail-shoe' }).lang('all').first()
const names = (all.data as unknown as { name: Record<string, string> } | null)?.name
// { it: 'Scarpa da trail', en: 'Trail shoe' }
```

**Repeater rows.** Every row of a `repeater` field has an `_id`; send it back on `update()` to keep the row's identity. Regenerate your types to see `_id` on the row type.

**Groups and repeaters.** Localized sub-fields are flattened with the rest, and `update()` merges them per language, pairing repeater rows by `_id`. Under `.lang('all')` they are dictionaries inside the group or row, so cast there too.

**Writing translations.** `create()` and `update()` accept a plain value (stored as the default-locale translation) or a dictionary for each localized field. Writes merge: locales you do not name are kept, and `{ fr: null }` clears one locale. `update()` has no `.lang()`; pass `Accept-Language` in `RequestOptions.headers` to choose the language of the echoed `data`. With a generated registry, cast the dictionary input, since the row types model the single-language shape:

```typescript
const result = await beechAdmin.collection('products').update(
  '550e8400-e29b-41d4-a716-446655440000',
  { name: { en: 'Trail running shoe' } },
  { headers: { 'Accept-Language': 'en' } },
)

if (result.error?.status === 409) {
  // entry-update-conflict: a concurrent write changed the entry — re-read and retry
}
```

See [Public API → Localization](/reference/public-api#localization) for the full negotiation and merge rules.

### Filtering Through a Relation (`.whereRelation()`)

`.whereRelation(alias, { where, logic })` filters the collection by a condition evaluated against the **target** of a declared relation branch — a server-side subquery, not a client-side second pass:

```typescript
// Posts whose category is named "Tech"
const { data } = await beech
  .collection('posts')
  .whereRelation('category_id', { where: { name: 'Tech' } })
  .list()

// Composes with ordinary conditions in the same filter payload
const recent = await beech
  .collection('posts')
  .where({ status: 'published' })
  .whereRelation('author_id', { where: { name: { contains: 'Jane' } }, logic: 'AND' })
  .orderBy('created_at', 'desc')
  .list()
```

It encodes into the existing `filter` parameter as a nested `in` condition, so no new query grammar reaches the server. Limits mirror [Relation Subquery Filters](/reference/public-api#relation-subquery-filters):

- **Max 2** relation subqueries per request; each inner `where` carries at most **5** conditions.
- **Depth 1** — a subquery inside a subquery returns `400`.
- Resolved target-id sets above **200** (or parent sets above **500**) are **refused with `400`**, never truncated.
- The inner query resolves against published entries only.

> [!NOTE]
> `.whereRelation()` types the *alias* against the row's own keys, but the inner `where` field names are `Record<string, FieldFilter>` — validated server-side, not at compile time, since the server does not yet publish a relation → target-seed type map.

---

## Server Client (`@beechcms/client/server`)

The server entrypoint is intended for secure backend environments (Next.js Server Actions, Route Handlers, Astro endpoints, Cloudflare Workers, Node.js scripts). It includes write capabilities (`create`, `update`) and supports runtime `RequestOptions` (e.g., Next.js caching and revalidation tags).

### Quick Start

```typescript
import { createBeechServerClient } from '@beechcms/client/server'

export const beechAdmin = createBeechServerClient({
  baseUrl: process.env.BEECH_API_URL || 'https://api.yourdomain.com',
  secretKey: process.env.BEECH_SECRET_KEY!,
})
```

> [!NOTE]
> Requests sent with the secret key skip the Time-Trap and honeypot checks. Seed flags still apply. Anonymous browser forms use the dedicated [Forms SDK (`@beechcms/forms-react`)](/features/forms) with no key.

### 1. Creating Content (`create`)

Submits a `POST` request to `/api/v1/public/:seed/add`:

```typescript
const result = await beechAdmin.collection('articles').create({
  title: 'Announcing BeechCMS 1.0',
  slug: 'announcing-beechcms-1-0',
  category: 'news',
  status: 'published',
  body: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Welcome to BeechCMS!' }],
      },
    ],
  },
})

if (!result.error) {
  console.log('Created article with ID:', result.data.id)
} else {
  console.error('Validation or server error:', result.error.errors || result.error.detail)
}
```

### 2. Updating Content (`update`)

Submits a `PUT` request to `/api/v1/public/:seed/edit/:id`:

```typescript
const result = await beechAdmin.collection('articles').update(
  'c7a82e9b-4321-4f8a-92bf-304918239012',
  {
    title: 'Announcing BeechCMS 1.0 (Updated)',
  },
)

if (!result.error) {
  console.log('Updated article successfully:', result.data)
}
```

### 3. Request Options & Next.js Revalidation

`RequestOptions` configures Next.js cache revalidation tags, fetch cache modes, abort signals, and custom HTTP headers. The query itself lives in the chain, so options are the **only** argument the terminal methods take:

- `.list(options?)`, `.first(options?)` and `.firstOrError(options?)` — options are the sole argument.
- `.create(input, options?)` — **second** argument.
- `.update(id, input, options?)` — **third** argument.

```typescript
// Revalidation on a fluent read
const result = await beechAdmin
  .collection('articles')
  .where({ status: 'published' })
  .limit(20)
  .list({
    next: {
      revalidate: 3600, // Revalidate every hour in Next.js
      tags: ['articles'],
    },
    headers: {
      'X-Custom-Client': 'Website-SSR',
    },
    signal: AbortSignal.timeout(5000), // 5-second abort signal
  })

// Custom audit header with .update() (third argument)
const updateResult = await beechAdmin.collection('articles').update(
  'c7a82e9b-4321-4f8a-92bf-304918239012',
  { title: 'Announcing BeechCMS 1.0 (Patched)' },
  { headers: { 'X-Audit-Reason': 'editorial-fix' } },
)
```

---

## Type Safety & Generics

The client takes a **Seed registry** generic: a map of seed slug → row interface. `collection()` restricts its argument to the registry keys, and `.where()` / `.select()` / `.orderBy()` / `.whereRelation()` restrict their field names to the keys of the selected row (`.where()` also accepts the system columns). `.include()` takes any string.

### Recommended: generate the registry from live D1

Do not hand-maintain the registry. [`beech types generate`](/build/cli-workflows#_3-typescript-type-generation) introspects the deployed schema and writes `beech.generated.ts`, exporting `BeechDatabase` (aliased as `SeedRegistryTypes`) plus a `SCHEMA_FINGERPRINT` constant:

```bash
npx beech types generate                      # → beech.generated.ts (local D1)
npx beech types generate --remote -o src/types/beech.ts
```

```typescript
import { createBeechBrowserClient } from '@beechcms/client/browser'
import { SCHEMA_FINGERPRINT, type BeechDatabase } from './beech.generated'

export const beech = createBeechBrowserClient<BeechDatabase>({
  baseUrl: process.env.NEXT_PUBLIC_BEECH_API_URL!,
  publishableKey: process.env.NEXT_PUBLIC_BEECH_PUBLISHABLE_KEY!,
  schemaFingerprint: SCHEMA_FINGERPRINT,
})

await beech.collection('artciles')            // ✗ compile error — not a seed slug
await beech.collection('articles').select(['titel'])  // ✗ compile error — not a branch alias
beech.collection('articles').where({ titel: 'x' })   // ✗ compile error — not a branch alias
```

Generated types go stale the moment someone applies a schema change. Pass the generated `SCHEMA_FINGERPRINT` as `schemaFingerprint` (both clients accept it) and every response whose `X-Schema-Revision` header differs returns a `409` problem with `type: 'schema_drift'` instead of data typed against the old schema. Without `schemaFingerprint` the check is off.

> [!TIP]
> The runtime check fires only once a request is made. Guard drift in CI as well: [`beech types check`](/build/cli-workflows#_3-typescript-type-generation) regenerates in memory and fails on mismatch, without touching the working tree:
>
> ```bash
> npx beech types check --remote -o src/types/beech.ts   # exits 1 when committed types are stale
> ```
>
> For manifest-vs-deployed drift, `npx beech schema diff` already exits `1` on its own.

### Hand-written registry (dynamic or partial schemas)

```typescript
import type { TipTapDoc, RichtextEnvelopeV1 } from '@beechcms/client/richtext'
import { createBeechBrowserClient } from '@beechcms/client/browser'

// 1. Define content models
export interface Article {
  id: string
  slug: string
  title: string
  category: string
  body: TipTapDoc | RichtextEnvelopeV1
  cover_image?: string
  views: number
  status: 'draft' | 'published'
  created_at: number
}

export interface Author {
  id: string
  name: string
  bio?: string
}

// 2. Define the Seed registry map
export interface AppContentRegistry {
  articles: Article
  authors: Author
}

// 3. Initialize typed client
export const beech = createBeechBrowserClient<AppContentRegistry>({
  baseUrl: 'https://api.yourdomain.com',
  publishableKey: process.env.NEXT_PUBLIC_BEECH_PUBLISHABLE_KEY!,
})

// Types are automatically inferred!
const listRes = await beech.collection('articles').where({ status: 'published' }).list()
if (!listRes.error) {
  // listRes.data is typed as Article[]
  const firstTitle = listRes.data[0].title
}
```

> [!NOTE]
> The typed surface stops at the row: `.include()` aliases and `.whereRelation()` inner conditions are not checked at compile time. A `.where()` filter built at run time, typed `Record<string, FieldFilter>`, is accepted as is. Untyped JavaScript consumers can omit the generic entirely — `collection()` then accepts any string and returns `Record<string, unknown>` rows.

---

## Webhook Signature Verification (`@beechcms/client/webhooks`)

BeechCMS sends timestamped HMAC-SHA256 signatures (`t=<unix_sec>,v1=<hex>`, signed over `${timestamp}.${payload}`) in the `x-beechcms-signature` header on automation webhook events. The `@beechcms/client/webhooks` submodule provides constant-time, zero-dependency cryptographic verification and replay protection (300-second default tolerance window) implemented entirely via standard Web Crypto (`crypto.subtle`).

### Methods & Constants

- **`constructWebhookEvent<T>(options)`**: Verifies the timestamped HMAC-SHA256 signature (within `toleranceSeconds`, defaulting to `300`) and returns the deserialized JSON payload typed as `T`. Throws `WebhookVerificationError` if the signature is invalid, expired, or secret/payload is missing.
- **`verifyBeechWebhookSignature(options)`**: Returns `Promise<boolean>` in constant time (`timingSafeEqual`), enforcing the replay tolerance window (`toleranceSeconds?: number | null`, default `300`). Never throws runtime exceptions on invalid signatures or malformed inputs.
- **`BEECH_SIGNATURE_HEADER`**: Constant string `'x-beechcms-signature'`.
- **`DEFAULT_WEBHOOK_TOLERANCE_SECONDS`**: Constant number `300`.

### Example: Next.js App Router Webhook Route Handler

```typescript
// app/api/webhooks/beech/route.ts
import {
  BEECH_SIGNATURE_HEADER,
  constructWebhookEvent,
  WebhookVerificationError,
} from '@beechcms/client/webhooks'

interface ArticleWebhookPayload {
  event: 'entry.created' | 'entry.updated' | 'entry.published'
  seed: string
  entry: {
    id: string
    slug: string
    title: string
  }
}

export async function POST(request: Request) {
  const signature = request.headers.get(BEECH_SIGNATURE_HEADER)
  const rawPayload = await request.text()

  try {
    const event = await constructWebhookEvent<ArticleWebhookPayload>({
      payload: rawPayload,
      signature,
      secret: process.env.BEECH_WEBHOOK_SECRET!,
    })

    console.log(`Verified webhook event "${event.event}" for entry:`, event.entry.id)

    // Trigger on-demand revalidation or sync
    return Response.json({ received: true })
  } catch (error) {
    if (error instanceof WebhookVerificationError) {
      return new Response(`Unauthorized: ${error.message}`, { status: 401 })
    }
    return new Response('Invalid webhook payload', { status: 400 })
  }
}
```

---

## TipTap RichText Rendering (`@beechcms/client/richtext`)

BeechCMS stores RichText fields as TipTap AST JSON trees wrapped in Botanical schema envelopes (`{ schemaVersion: 1, doc: { ... } }`).

The `@beechcms/client/richtext` submodule is an **isomorphic, zero-dependency renderer** that transforms TipTap ASTs into sanitized, semantic HTML and plain text without requiring `@tiptap/html`, ProseMirror, or synthetic DOM polyfills (`jsdom`). It runs universally on Cloudflare Workers, Node.js, and browsers.

### Features & Security Invariants

- **Fail-Safe Normalization:** Automatically unwraps schema envelopes (`{ schemaVersion: 1, doc }`) and raw doc objects. Invalid inputs gracefully return `""`.
- **Automatic XSS Protection:** Strict character escaping (`&`, `<`, `>`, `"`, `'`) and strict URL protocol validation (`http:`, `https:`, `mailto:`, `tel:`, or relative paths, blocking `javascript:` and `data:` schemes).
- **Full AST Support:** Headings (`h1`–`h6`, with `textAlign` support), paragraphs, blockquotes, code blocks (`<pre class="richtext-code-block"><code>`), lists (bullet, ordered, task lists with checkboxes), tables (headers, rows, cells, colspan, rowspan), horizontal rules, line breaks (`hardBreak`), images (with safe `src`, `alt`, and `title`), and formatting marks (`bold`/`strong`, `italic`/`em`, `underline`/`u`, `strike`/`s`, `code`, `link`, `highlight`, `superscript`, `subscript`, and `textStyle` colors).

### API Reference

```typescript
import {
  renderRichText,
  renderRichTextHtml,         // Functional alias for renderRichText
  richTextToPlainText,
  extractPlainText,           // Functional alias for richTextToPlainText
  normalizeRichtextDocument,  // Validates and extracts AST doc from raw value or envelope
  escapeHtml,                 // Strict HTML character escaping
  isSafeUrl,                  // Strict protocol safety validator
  RICHTEXT_SCHEMA_VERSION,    // Schema version constant (1)
} from '@beechcms/client/richtext'
import type {
  TipTapDoc,
  TipTapNode,
  TipTapMark,
  TipTapMarkType,
  RichtextEnvelopeV1,
} from '@beechcms/client/richtext'
```

#### 1. Rendering Semantic HTML (`renderRichText` / `renderRichTextHtml`)

```tsx
// app/blog/[slug]/page.tsx
import { beech } from '@/lib/beech'
import { renderRichText } from '@beechcms/client/richtext'

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const result = await beech.collection('articles').where({ slug }).firstOrError()
  if (result.error) return <div>Post not found</div>

  const post = result.data
  const htmlContent = renderRichText(post.body)

  return (
    <article className="prose max-w-2xl mx-auto py-8">
      <h1>{post.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: htmlContent }} />
    </article>
  )
}
```

#### 2. Extracting Clean Plain Text (`richTextToPlainText` / `extractPlainText`)

Extracts unformatted text with whitespace separation between block elements, stripping tags and metadata. Ideal for generating SEO meta descriptions, OpenGraph summaries, and RSS feeds:

```typescript
import { richTextToPlainText } from '@beechcms/client/richtext'

const rawAst = post.body // TipTap AST or Envelope V1
const plainSnippet = richTextToPlainText(rawAst)

// Output clean snippet:
console.log(plainSnippet)
// => "Welcome to BeechCMS. In this article, we explore modern headless architecture..."

// Perfect for Next.js metadata:
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const result = await beech.collection('articles').where({ slug }).firstOrError()
  if (result.error) return { title: 'Not Found' }

  const snippet = richTextToPlainText(result.data.body).slice(0, 160)

  return {
    title: result.data.title,
    description: snippet,
  }
}
```

---

## Media URL Builders (`media` & `mediaSrcSet`)

The root `@beechcms/client` package provides zero-dependency URL builders for generating canonical media transformation URLs and responsive `srcset` strings for BeechCMS media routes:

### 1. Generating Canonical Variant URLs (`media`)

`media(keyOrUrl, options)` generates the deterministic, canonical query URL for named presets. It cleans up redundant defaults (`format=original`, `quality=medium`) and prevents parameter permutation attacks:

```typescript
import { media } from '@beechcms/client'

// Root-relative URL: "/api/media/1717000000-a1b2c3d4-photo.jpg?preset=card"
const cardUrl = media('1717000000-a1b2c3d4-photo.jpg', { preset: 'card' })

// Absolute URL with format & quality:
// "https://api.yourdomain.com/api/media/1717000000-a1b2c3d4-photo.jpg?preset=card&format=webp&quality=high"
const webpUrl = media('1717000000-a1b2c3d4-photo.jpg', {
  baseUrl: 'https://api.yourdomain.com',
  preset: 'card',
  format: 'webp',
  quality: 'high',
})
```

Any other query on `keyOrUrl` is replaced, except the read grant (`exp`, `sig`) of a private file: the authenticated API returns private file URLs with a grant, and `media()` and `mediaSrcSet()` keep it so the variant stays readable. See [Who can read a file](/features/media-engine#who-can-read-a-file).

### 2. Generating Responsive `srcset` Attributes (`mediaSrcSet`)

`mediaSrcSet(keyOrUrl, presets, options)` builds an ordered, de-duplicated `srcset` string using scale presets (`w-<width>`):

```tsx
import { media, mediaSrcSet } from '@beechcms/client'

export function ArticleImage({ assetKey }: { assetKey: string }) {
  return (
    <img
      src={media(assetKey, { preset: 'card', format: 'webp' })}
      srcSet={mediaSrcSet(assetKey, ['w-640', 'w-1280', 'w-1920'], { format: 'webp' })}
      sizes="(max-width: 768px) 100vw, 640px"
      alt="Article cover"
      loading="lazy"
    />
  )
}
```

> [!NOTE]
> `mediaSrcSet` accepts only scale presets (`w-<width>`). Supplying a fixed crop preset (like `card` or `thumbnail`) throws a `TypeError`, preventing misleading intrinsic width descriptors.
> For details on available presets and edge cache behavior, see [Media Engine Reference](/reference/media-engine).

---

## Result Handling & RFC 9457 Problem Details

Both `@beechcms/client/browser` and `@beechcms/client/server` encapsulate network, HTTP (4xx/5xx), server validation, and schema-drift errors into a deterministic discriminated union: `BeechResult<T>` (`{ data: T; error: null } | { data: null; error: BeechProblem }`), or `BeechListResult<T>` for `.list()`, which also carries `meta`. Requests **never throw on HTTP responses, server validation failures, or network errors**:

> [!NOTE]
> **Fail-fast programmer errors that throw/reject instead of returning `BeechResult`:**
> - **Invalid client configuration** (`createBeechBrowserClient` / `createBeechServerClient`): throws `Error` / `TypeError` synchronously at creation.
> - **Conflicting `.where()` operators** on the same field across chained calls: throws `Error` synchronously from `.where()`.
> - **Unknown filter operators** (`{ price: { bogus: 1 } }`): throws `TypeError` at serialization time (synchronously from `.build()` / `buildSearchParams()`, or rejects the returned `Promise` from `.list()` / `.first()` / `.firstOrError()` before any HTTP request is sent).
> - **Invalid media helper arguments** (`media()` / `mediaSrcSet()`): throws `TypeError` synchronously.

```typescript
const result = await beech.collection('articles').list()

if (!result.error) {
  // TypeScript narrows result to: { data: Article[], meta: ListMeta, error: null }
  console.log(result.data)
} else {
  // TypeScript narrows result to: { data: null, meta: null, error: BeechProblem }
  console.error('HTTP Status:', result.error.status)
  console.error('Title:', result.error.title)
  console.error('Detail:', result.error.detail)

  // Validation errors array from 422 responses
  if (result.error.errors) {
    result.error.errors.forEach((err) => console.error(`${err.field}: ${err.message}`))
  }
}
```

Exactly one of `data` and `error` is set, except for `.first()` with no match, where both are `null`. Two client-side problem types complete the server's codes:

| `type` | `status` | When |
|---|---|---|
| `about:blank` with title `Network Error` | `0` | `fetch` itself failed (offline, DNS, CORS). |
| `invalid-response` | the HTTP status (usually `200`) | A successful response without a JSON body. The usual cause is a `baseUrl` that points at the dashboard (`/admin`) or at a site that answers every path with HTML; `detail` names the URL and the content type received. |

---

## Related Guides

- [Forms SDK (@beechcms/forms-react)](/features/forms) — Interactive React form components and hooks with zero-secret invisible anti-bot defenses.
- [Public REST API](/reference/public-api) — Direct HTTP endpoints, query parameter specifications, and authentication headers.
- [Automations & Webhooks](/features/automations) — Triggering webhooks and notifications on content mutations.
