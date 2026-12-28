---
title: Public API
description: Routes under /api/v1/public for websites, apps and forms to read, create and edit entries.
type: reference
---

# Public API

The Public API, under `/api/v1/public`, serves frontends and public forms.

Errors are [problem details](/reference/error-model). The [client SDK](/reference/client-sdk) wraps these routes.

## Permission model {#permission-model}

### Seed flags

A Seed opens each operation with a flag. Without it, the operation is refused.

| Flag | Opens |
| --- | --- |
| `allowPublicRead` | `GET /:seed` |
| `allowPublicPost` | Anonymous `POST /:seed/add` |
| `allowPublicEdit` | `PUT` and `PATCH /:seed/edit/:id` |

A Seed with no flag, and a read on a Seed without `allowPublicRead`, answer `404 seed-not-found`, like a Seed that does not exist. A Seed with another public flag answers `403 operation-not-allowed` on a write it does not allow. A request with the secret key can create entries without `allowPublicPost`, on a Seed that has at least one flag.

### Keys

Send the key in the `X-API-Key` header.

| Key | Variable | Allows | Local value |
| --- | --- | --- | --- |
| Publishable | `BEECH_PUBLISHABLE_KEY` | `GET`, `HEAD`, `OPTIONS` | `beech_pk_dev` |
| Secret | `BEECH_SECRET_KEY` | Every method, server side only | `beech_sk_dev` |

| Case | Status | `type` |
| --- | --- | --- |
| Wrong key | `401` | `public-api-key-unauthorized` |
| Publishable key on a write | `403` | `public-api-secret-key-required` |
| No secret key configured on a write, or no key at all on a read | `403` | `public-api-not-configured` |
| `beech_sk_dev` with `ENV` other than `development` | `403` | `public-api-dev-secret-key` |

These routes need no key: `GET /health`, `GET /timetrap/token`, `GET /:seed/schema` and `POST /:seed/add`. A key sent to `/add` is still checked. Editing always needs the secret key.

### Entries and fields

- Reads return published entries only, unless `PUBLIC_PUBLISHED_ONLY` is `false`. A draft answers like a missing entry.
- [Trashed](/features/trash) entries are never returned.
- A field with `policies.public: false` is never public. `policies.public: true` keeps a field public whatever its classification. Without either, `internal` and `restricted` fields are withheld.

## Rate limiting {#rate-limiting}

Requests are limited per client IP, Seed and kind (read or write). With the [`PUBLIC_READ_RATE_LIMITER` and `PUBLIC_WRITE_RATE_LIMITER`](/reference/configuration) bindings, Cloudflare applies them as well as the in-memory limit of the Worker: bursts of 60 reads and 10 writes, refilled at 1 and 0.2 per second.

A refused request answers `429 rate-limit-exceeded` with `Retry-After`. Responses carry `X-RateLimit-Limit` and `X-RateLimit-Remaining` when the limiter reports them.

## Get a Seed schema {#seed-schema}

`GET /api/v1/public/:seed/schema`

Returns the public fields of a Seed, for building forms.

```json
{
  "slug": "posts",
  "label": "Post",
  "labelPlural": "Posts",
  "allowPublicRead": true,
  "allowPublicPost": false,
  "allowPublicEdit": false,
  "branches": [
    {
      "alias": "priority",
      "type": "tags",
      "label": "Priority",
      "options": [{ "label": "low", "value": "low", "color": "#64748b" }],
      "multiple": false,
      "requiredOnCreate": false,
      "policies": { "classification": "public", "public": true, "visibility": "full" }
    }
  ]
}
```

A field also carries `placeholder`, `helpText`, `default` and `textOptions` when the Seed declares them. `multiple` is present on `tags` fields.

A `tags` value is always an array. It accepts at most 10 tags of 25 characters, and only the listed `options` if the field has them. See [Tag values](/build/schema-modeling#tag-values).

## Read entries {#read}

`GET /api/v1/public/:seed`

Needs `allowPublicRead` and a key.

| Parameter | Description |
| --- | --- |
| `id` or `slug` | Return one entry |
| `page`, `limit` | Pagination. `limit` is at most 100 |
| `all=true` | Up to 100 entries, without pagination |
| `latest=N` | The N newest entries, 1 to 100 |
| `search` | Search across content fields and slug |
| `orderBy`, `orderDir` | Field alias or system column, `asc` or `desc` |
| `filter` | JSON filter |
| `fields` | Comma-separated aliases to return |
| `include` | Relations to [expand](#relation-expansion-include) |
| `lang` | A locale code or `all`, see [Localization](#localization) |

One entry, `GET /api/v1/public/posts?slug=my-article`:

```json
{
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "slug": "my-article",
    "status": "published",
    "created_at": 1713600000,
    "updated_at": 1713600000,
    "title": "My article"
  },
  "meta": { "seed": "posts" }
}
```

Fields sit next to the system columns. A list returns `data` as an array, with `meta` holding `total`, `page`, `limit`, `returned` and `seed`.

`repeater` rows carry an `_id`, see [Row identity](/build/schema-modeling#row-identity).

| Status | `type` | When |
| --- | --- | --- |
| `404` | `entry-not-found` | No such entry |
| `400` | `invalid-filter`, `invalid-include`, `invalid-subquery`, `invalid-lang` | Bad parameter |

### Filters

```json
{
  "logic": "AND",
  "where": [
    { "field": "price", "op": "gte", "value": 100 },
    { "field": "tags", "op": "has_any_tag", "value": ["design", "dev"] }
  ]
}
```

Operators: `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `contains`, `not_contains`, `starts_with`, `ends_with`, `is_empty`, `is_not_empty`, `in`, `not_in`, `has_tag`, `has_any_tag`, `has_all_tags`.

On a `tags` field, `eq`, `contains` and `in` test membership, and `neq`, `not_contains` and `not_in` negate it.

## Relation expansion (`include`) {#relation-expansion-include}

`include` adds the related entries under `_includes`.

```http
GET /api/v1/public/posts?slug=my-article&include=category
X-API-Key: beech_pk_dev
```

```json
{
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "slug": "my-article",
    "status": "published",
    "category": "8a01f92e-3367-42f2-8ce1-b9242a7fa5bc",
    "_includes": {
      "category": { "id": "8a01f92e-3367-42f2-8ce1-b9242a7fa5bc", "slug": "technology", "status": "published", "name": "Technology" }
    }
  },
  "meta": { "seed": "posts" }
}
```

- Depth is 1: `category.parent` answers `invalid-include`.
- At most 3 relations per request, and 200 target ids per relation.
- The field must be public and the target Seed must set `allowPublicRead`.
- `_includes` is filled even when `fields` leaves the relation out.

## Relation subquery filters {#relation-subquery-filters}

Filter by a condition on the related entry: give an `in` condition a nested filter as its value.

```json
{
  "where": [
    { "field": "category", "op": "in", "value": { "where": [{ "field": "name", "op": "eq", "value": "Tech" }] } }
  ]
}
```

- The relation must be reachable as with `include`, and `op` must be `in`. An array of ids is also accepted.
- The inner fields must be public and filterable, and only published targets match.
- At most 2 subqueries per request, 5 conditions each, without nesting.
- More than 200 matching targets, or 500 matching parents, is refused.

Errors: `400 invalid-subquery` or `invalid-filter`.

## Localization {#localization}

This applies only to projects with [localized fields](/features/localization). The response language is the first match of `?lang=`, `Accept-Language` and the default locale. A region such as `en-US` falls back to `en`. A well-formed code that is not registered is ignored, and a malformed one answers `400 invalid-lang`.

Localized fields are returned as plain values, falling back to the default locale, then to the first translation, then `null`. With `lang=all` (or `*`) they are `{ locale: value }` objects:

```json
{ "name": { "en": "Trail shoe", "it": "Scarpa da trail" } }
```

`filter` and `orderBy` use the value of the response language, or of the default locale with `lang=all`. `search` matches every translation, and `include` uses the same language. Localized [sub-fields](/features/localization#localized-sub-fields) follow the same rules.

### Writing localized fields

| Value sent | Effect |
| --- | --- |
| Plain value | Sets the default-locale translation |
| `{ "en": "..." }` | Sets the named locales and keeps the others. Unregistered keys are dropped |
| `{ "fr": null }` | Clears that locale |
| `null` | Clears every translation |

`repeater` rows are matched by `_id`. A write with rows lacking `_id` that would lose translations is refused. `requiredOnCreate` checks the default locale only. If the entry changes while translations are being merged, the edit answers `409 entry-update-conflict`: read it again and retry.

## Response headers and caching {#response-headers-and-caching}

| Header | When | Value |
| --- | --- | --- |
| `Content-Language` | Single-language responses | The resolved locale |
| `Vary` | Negotiated responses | Includes `Accept-Language` |
| `Cache-Control` | Successful reads | `public, max-age=0, must-revalidate`. [`PUBLIC_READ_MAX_AGE`](/reference/configuration) sets 1 to 86400 seconds |
| `ETag` | Successful reads | Send it as `If-None-Match` to get `304` |
| `X-Beech-Cache` | Reads that use the edge cache | `HIT`, `MISS`, `REVALIDATED` or `BYPASS` |

A write is visible on the next read: the edge cache key includes a revision that changes with every write to the Seed, to the Seeds it reaches through relations, to the languages or to the schema. An entry stays at the edge for at most five minutes, errors are not cached, and the key is checked before the cache.

### `X-Schema-Revision` {#x-schema-revision}

Public API responses carry `X-Schema-Revision: v2:<32 hex characters>`, a fingerprint of the schema. The client SDK compares it with the `SCHEMA_FINGERPRINT` it was generated with and reports `409 schema_drift` when they differ.

## Get a form token {#timetrap-token}

`GET /api/v1/public/timetrap/token`

```json
{ "token": "...", "minDeltaSeconds": 1.5 }
```

The single-use token protects anonymous forms. Without the `PUBLIC_TIME_TRAP_SECRET` secret the route answers `503 time-trap-not-configured`.

## Create an entry {#create}

`POST /api/v1/public/:seed/add`

There are two ways to call it:

- With the secret key, from a server.
- Anonymously, with `_timeTrapToken` in the body or the `x-time-trap` header. The honeypot fields `fax_number`, `website_url`, `middle_name`, `secondary_phone`, `_gotcha` and `honeypot` must be empty. A name the Seed declares as a Branch is that Branch, not a honeypot.

```http
POST /api/v1/public/posts/add
X-API-Key: beech_sk_dev
Content-Type: application/json
Idempotency-Key: request-001

{ "status": "published", "slug": "my-article", "data": { "title": "My article" } }
```

| Caller | Status of the new entry |
| --- | --- |
| Anonymous | `defaultPublicStatus` of the Seed, or `draft`. A `status` in the body is ignored |
| Secret key | `status`, else `defaultPublicStatus`, else `published`. A `status` other than `draft`, `review` or `published` answers `400 invalid-status` |

Response `201`:

```json
{
  "success": true,
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "slug": "my-article",
  "data": { "id": "550e8400-e29b-41d4-a716-446655440000", "slug": "my-article", "status": "published", "title": "My article", "created_at": 1767225600, "updated_at": 1767225600 },
  "meta": { "seed": "posts" }
}
```

Without `slug`, the API builds one from the public, fully visible display name, `title` or `name` Branch, or from a random id. If that slug is taken, it adds a suffix. A `slug` you send that is taken answers `409 slug-conflict`.

`data` is the stored entry under the public read rules: hidden fields are absent, masked fields are masked, and defaults and timestamps are included. If the entry cannot be read back, `data` holds only `id` and `slug`.

An anonymous submission can name only published entries, outside the trash, of a Seed with `allowPublicRead`. Any other id answers `422 relation-target-not-found`, exactly as an unknown one does, so a required `relation` Branch that targets a Seed without `allowPublicRead` refuses every anonymous submission. A secret-key write can name any existing entry.

A body holds at most 10 MiB. The route stores no files: a body with `attachments`, or with a data URL or a base64 object in a `file` Branch, answers `400 attachments-not-supported`.

With an `Idempotency-Key`, repeating the same request answers `201` and creates nothing. `data` is the entry as it is now, or only its `id` and `slug` if it is gone. Keys last 24 hours, or `PUBLIC_IDEMPOTENCY_TTL_SECONDS`.

The API holds the key before it saves the entry, so two requests sent at once create one entry. While the first is unfinished, the other answers `409 idempotency-in-progress` with `Retry-After`: send the same request again. If the first never finishes, the same request takes over after 60 seconds and creates the entry under the id the first one held. A request that saves nothing frees its key.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `invalid-json-body`, `invalid-data-object`, `invalid-status`, `validation-failed` | Invalid body or values |
| `400` | `attachments-not-supported` | The body carries a file |
| `403` | `operation-not-allowed`, `forbidden-origin` | Not allowed, or an origin outside `ALLOWED_ORIGINS` |
| `409` | `slug-conflict`, `idempotency-key-conflict` | Slug taken, or key reused with another body |
| `409` | `idempotency-in-progress` | The first request with this key is still being processed |
| `413` | `request-body-too-large` | Over the body limit |
| `422` | `sensitive-field-write`, `dangerous-content` | Withheld field, or dangerous markup |
| `422` | `relation-target-not-found` | A `relation` Branch names an entry that does not exist or, for an anonymous submission, one that is not public |
| `422` | `media-reference-not-allowed` | An anonymous submission references a stored file |
| `422` | `honeypot-triggered`, `time-trap-missing`, `time-trap-replayed`, `time-trap-violation` | Anti-bot checks |
| `501` | `policy-not-implemented` | A field uses an unsupported policy |

## Edit an entry {#update}

`PUT` or `PATCH /api/v1/public/:seed/edit/:id`

Needs `allowPublicEdit` and the secret key. Both methods update partially: omitted fields stay, and `null` clears. A field with `requiredOnCreate` cannot be cleared: the edit answers `400 validation_failed`. A `repeater` list is replaced as a whole, so send existing rows with their `_id`.

```json
{ "status": "published", "data": { "title": "Updated title" } }
```

Response `200`: the same shape as create. `data` follows the language negotiation of a read.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `invalid-json-body`, `invalid-data-object`, `invalid-entry-id`, `invalid-slug`, `invalid-status`, `invalid-lang` | Invalid request |
| `400` | `validation_failed` | Invalid values. This route spells it with an underscore |
| `404` | `entry-not-found` | No such entry |
| `409` | `slug-conflict`, `entry-update-conflict` | Slug taken, or concurrent change |
| `422` | `sensitive-field-edit`, `dangerous-content` | Withheld field, or dangerous markup |

## Semantic search {#search}

`GET /api/v1/public/search/embed?q=<text>` returns the embedding of a query, `{ "data": [...], "shape": [<dimensions>] }`, using the `AI` binding. It answers `503` without the binding, `400` for a missing or too long query and `429` when rate limited, all as `{ "error": "..." }`.

`GET /api/v1/public/search/index/:seedSlug/manifest.json` and `/vectors.bin` serve the vector index of a Seed. See [Search](/features/search).
