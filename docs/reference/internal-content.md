---
title: Internal Content API
description: Routes under /api/content that list, read, write and delete the entries of a Seed with a dashboard or OAuth access token.
type: reference
---

# Internal Content API

The routes under `/api/content/:seed` work on the entries of one Seed, addressed by field alias.

Every route needs `Authorization: Bearer <access_token>`. The permission named on each route is checked on the Seed's scope, see [Roles and permissions](/manage/roles-permissions). Errors are [problem details](/reference/error-model), except the `401` and `403` of the authentication and permission checks.

Other routes on the same prefix:

- [Drafts and Trash API](/reference/drafts-and-trash-api)
- [Import and export API](/reference/import-export-api)
- [Views, notifications and stats API](/reference/views-and-notifications-api)

## Common errors

| Status | `type` | When |
| --- | --- | --- |
| `404` | `content-seed-not-found` | No Seed has this slug |
| `404` | `content-not-found` | No active entry matches the id or slug |
| `503` | `service-overloaded` | The database is overloaded. The response carries `Retry-After: 5` |

## Entry object

Reads return system columns at the top level and field values in `data`. Field visibility applies: a `hidden` field is absent, a `masked` one is masked.

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "slug": "hello-world",
  "status": "published",
  "created_at": 1713600000,
  "updated_at": 1713600000,
  "data": { "title": "Hello World", "view_count": 12 },
  "has_pending_draft": false
}
```

## List entries {#list-entries}

`GET /api/content/:seed`

Permission: `content:read`. Trashed entries are excluded.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `page` | number | `1` | Page number |
| `limit` | number | `25` | Page size, at most 100 |
| `offset` | number | | Rows to skip. Overrides `page` |
| `search` | string | | Search across content fields and slug |
| `sortBy` | string | | Field alias or `created_at`, `updated_at`, `slug`. Without it, newest `created_at` comes first |
| `sortDir` | `asc` \| `desc` | `asc` | Direction of `sortBy` |
| `filters` | JSON string | | Filter groups, see below |
| `kanbanAxis` | string | | Branch id of a kanban axis, see [Kanban board](#kanban-board) |

A single-choice `tags` field sorts by option order, or alphabetically without options, with empty values last. A multiple-choice `tags` field is ignored by `sortBy`.

`filters` is a list of groups, one per column:

```json
[
  {
    "columnId": "title",
    "type": "text",
    "conditions": [{ "op": "contains", "value": "hello" }]
  }
]
```

The operators are `eq`, `gt`, `gte`, `lt`, `lte`, `contains`, `is_empty` and `is_not_empty`. Invalid JSON and invalid groups are ignored without an error. With `kanbanAxis`, each group is `{ "column", "type", "conditions" }` instead, as `kanbanColumnFilter` from `@beechcms/core` builds it.

Response `200`:

```json
{
  "items": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "slug": "hello-world",
      "status": "published",
      "created_at": 1713600000,
      "updated_at": 1713600000,
      "data": { "title": "Hello World", "category": "8a01f92e-3367-42f2-8ce1-b9242a7fa5bc" },
      "has_pending_draft": false
    }
  ],
  "total": 42,
  "page": 1,
  "limit": 25,
  "relations": { "category": { "8a01f92e-3367-42f2-8ce1-b9242a7fa5bc": "Technology" } },
  "relationAvatars": {}
}
```

`relations` maps each relation alias to the labels of the ids on the page. `relationAvatars` maps them to image URLs.

::: warning
A request with none of `page`, `limit`, `offset`, `search`, `sortBy`, `filters` and `kanbanAxis` returns a bare array of [entry objects](#entry-object), not this envelope.
:::

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-slug` | The Seed slug is missing or malformed |
| `400` | `content-field-not-queryable` | `filters` or `sortBy` names a hidden or masked field that does not set `policies.filter` or `policies.sort` |
| `400` | `content-invalid-kanban-axis` | `kanbanAxis` is not a kanban candidate |

## Get an entry

`GET /api/content/:seed/:id`

`GET /api/content/:seed/by-slug/:slug`

Permission: `content:read`. Response `200`: one [entry object](#entry-object). Errors: the [common errors](#common-errors).

## Create an entry {#create-entry}

`POST /api/content/:seed`

Permission: `content:create`. Field values go at the top level of the body, not in `data`.

```json
{
  "status": "draft",
  "slug": "hello-world",
  "title": "Hello World",
  "view_count": 0
}
```

| Key | Description |
| --- | --- |
| `status` | `draft` (default), `review` or `published` |
| `slug` | Optional. Without it the slug comes from the display-name field, `title` or `name`, if that field is public with `visibility: 'full'`; otherwise it is the entry id. It is lowercased, made URL-safe and cut at 80 characters |
| any field alias | The field value. Defaults apply to omitted fields, and required fields must have a value |

A `repeater` row may omit `_id`, and the server generates it. See [Row identity](/build/schema-modeling#row-identity).

Response `201`: `{ "id": "550e8400-e29b-41d4-a716-446655440000" }`. The `create` [automations](/reference/automations-api) of the Seed run.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-json` | The body is not JSON |
| `400` | `content-invalid-status` | Unknown `status` |
| `400` | `content-validation-failed` | Unknown alias, wrong type, missing required field, a group holding only unknown keys, a repeated or malformed row `_id`, or the mask `••••••••` sent to a masked field. `errors[]` names the fields |
| `409` | `content-slug-conflict` | The slug is taken |
| `409` | `content-unique-conflict` | A unique field already holds this value |
| `422` | `content-dangerous-content` | Dangerous markup in a text or rich text field |
| `422` | `content-hook-validation-failed` | A lifecycle hook rejected the entry |
| `422` | `relation-target-not-found` | A relation points to an entry that does not exist |
| `501` | `content-policy-not-implemented` | A field uses a policy the server does not implement |

## Update an entry {#update-entry}

`PUT /api/content/:seed/:id`

Permission: `content:update`. The update is partial: omitted fields keep their value, and `null` clears a field. `status` changes only when you send it.

```json
{
  "status": "published",
  "title": "Updated title",
  "view_count": null
}
```

To avoid overwriting someone else's change, send the `updated_at` you read, either as the `If-Match` header or as `updated_at` in the body. If the entry changed since, the request answers `409 content-update-conflict`. Every write raises `updated_at`, so two writes in the same second also conflict.

Send each existing `repeater` row with its `_id`. [Localized sub-fields](/features/localization#localized-sub-fields) are merged per language. A field with `privacy: 'hash'` cannot be updated here: use [Rotate a hashed field](#rotate-hashed-field).

Response `200`: `{ "success": true }`. The `update` automations run.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-json`, `content-invalid-status`, `content-missing-slug`, `content-validation-failed` | Invalid input, including the mask `••••••••` sent to a masked field. Leave the field out to keep its value |
| `409` | `content-slug-conflict`, `content-unique-conflict` | A slug or unique value is taken |
| `409` | `content-update-conflict` | The entry changed after you read it |
| `422` | `content-sensitive-field-edit` | The body writes a hashed field |
| `422` | `content-dangerous-content`, `content-hook-validation-failed`, `relation-target-not-found` | As on create |

## Delete an entry {#delete-entry}

`DELETE /api/content/:seed/:id`

Permission: `content:delete`. Without parameters the entry moves to the [Trash](/reference/drafts-and-trash-api#trash): its slug is freed, and its relations, saved draft and files stay so that it can be restored.

With `?purge=true` the entry must already be in the Trash. The purge erases the row, its relation and draft rows, and the R2 files referenced by its `file`, `json`, `repeater` and `group` fields. A file that something else still references, such as an entry template, is kept. Removing files is best-effort. Images inside rich text are not removed.

To purge only the version you read, send its `updated_at` as `If-Match`. Restoring an entry changes its version. The header is ignored without `purge=true`.

Both forms run the `beforeDelete` and `afterDelete` hooks and the `delete` automations.

Response `200`: `{ "success": true, "softDeleted": true }`. `softDeleted` is `false` after a purge.

| Status | `type` | When |
| --- | --- | --- |
| `404` | `content-not-found` | No entry, or `purge=true` on an entry that is not in the Trash |
| `409` | `content-update-conflict` | `purge=true` with an `If-Match` that is not the current version |
| `409` | `relation-in-use` | Another entry points here through a relation that restricts deletion, or `purge=true` on an entry that is still [referenced](/reference/drafts-and-trash-api#referenced-entries) |

```json
{
  "type": "https://beechcms.dev/problems/relation-in-use",
  "status": 409,
  "errors": [
    { "field": "comments.post", "expected": "0 referencing entries", "received": "2 referencing entries", "references": { "active": 2, "trashed": 0 } }
  ]
}
```

The `errors` entries name the referencing Seed and field, and count the entries that are active and in the Trash. The example omits the other problem members.

## Update many entries {#bulk-update}

`PATCH /api/content/:seed/bulk`

Permission: `content:update`. Sets the same values on 1 to 500 entries.

```json
{
  "ids": ["550e8400-e29b-41d4-a716-446655440000"],
  "fields": {
    "featured": true,
    "topics": { "mode": "add", "value": ["8a01f92e-3367-42f2-8ce1-b9242a7fa5bc"] }
  }
}
```

For a multiple relation, send an array to replace the list, or `{ "mode": "replace" | "add" | "remove", "value": [ids] }`.

Hidden fields, fields with a privacy setting other than `plain` and localized fields cannot be bulk edited. Lifecycle hooks and automations do not run, and trashed entries are skipped.

Response `200`:

```json
{
  "updated": 1,
  "failed": [
    {
      "id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
      "problem": { "status": 422, "type": "content-not-found", "detail": "..." }
    }
  ]
}
```

A failed id does not fail the request. `problem.type` is a bare code: `content-not-found`, `relation-target-not-found`, `content-unique-conflict` or `bulk-update-error`. For an unexpected failure `detail` is `Database error`, and the cause is in the Worker log.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-json` | The body is not JSON |
| `400` | `bulk-invalid-ids`, `bulk-size-exceeded` | `ids` is empty or not strings, or holds more than 500 |
| `400` | `bulk-invalid-fields`, `bulk-unknown-field`, `bulk-invalid-field-value` | `fields` is invalid |
| `400` | `field-not-bulk-editable` | A field cannot be bulk edited |
| `400` | `content-validation-failed` | A value fails validation, or clears a field required on update |
| `422` | `content-dangerous-content` | Dangerous markup |

## Facets

`GET /api/content/:seed/facets`

Permission: `content:read`. Returns the statuses and tag values used by active entries, for building filters.

```json
{
  "statuses": ["draft", "published"],
  "tagsByColumnId": { "priority": ["high", "low"] }
}
```

`tagsByColumnId` is keyed by field alias. Hidden and masked fields are omitted.

## Back-references {#backrefs}

`GET /api/content/:seed/:id/backrefs`

Permission: `content:read`. Lists the entries that point to this one, grouped by referencing Seed and field. Only Seeds you can read appear.

| Parameter | Default | Description |
| --- | --- | --- |
| `group` | | `<sourceSlug>:<fieldAlias>`, to page through one group. Without it, each non-empty group carries its first 3 items |
| `page` | `1` | Page inside `group` |
| `limit` | `20` | Page size inside `group`, at most 100 |

```json
{
  "groups": [
    {
      "sourceSlug": "comments",
      "sourceLabel": "Comment",
      "branchAlias": "post",
      "branchLabel": "Post",
      "relationship": "many-to-one",
      "restricts": true,
      "total": 1,
      "items": [
        {
          "id": "661e8400-e29b-41d4-a716-446655440111",
          "displayName": "Great article",
          "status": "published",
          "updated_at": 1713600000
        }
      ]
    }
  ]
}
```

`restricts` marks a relation that blocks deletion. `displayName` is `null` when its field is hidden and `••••••••` when masked.

Errors: `404 not-found` for an unknown Seed, entry or group, `400 bad-request` for invalid parameters.

## Kanban board {#kanban-board}

A Seed supports a board when drafts are off and it has a `boolean` field, or a single-choice `tags` field with `options`, that is not localized. `resolveKanbanConfig(seed)`, `resolveKanbanColumns(branch)` and `kanbanColumnFilter(branch, value)` from `@beechcms/core` compute the axes, columns and column filters.

| Axis type | Columns, in order |
| --- | --- |
| `tags` | One per option, then the empty column |
| `boolean` | `false`, `true`, then the empty column |

Read one column with [List entries](#list-entries), passing `kanbanAxis=<branchId>` and `filters=[kanbanColumnFilter(branch, value)]`. Rows come in board order. The empty column of a `tags` axis also holds entries whose value is no longer an option. When the axis field is required, the empty column is a fallback: entries cannot be moved into it.

### Move a card

`PATCH /api/content/:seed/:id/kanban-move`

Permission: `content:update`.

```json
{ "axisBranchId": "br_02", "position": "a0V", "axis": { "value": "done" } }
```

| Field | Type | Description |
| --- | --- | --- |
| `axisBranchId` | string | Required. Branch id of the axis |
| `position` | string | Required. Fractional-index key of the card in the destination column |
| `axis` | `{ value: string \| null }` | Only for a move to another column. `null` is the empty column |

Response `200`: `{ "success": true }`.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-body` | `axisBranchId`, `position` or `axis.value` is invalid |
| `400` | `content-invalid-kanban-axis` | The branch is not a kanban axis |
| `409` | `content-update-conflict` | The entry changed during the move |
| `422` | `content-validation-error` | The value is not valid for the axis, or is `null` on a required axis |

## Rotate a hashed field {#rotate-hashed-field}

`POST /api/content/:seed/:id/rotate-field`

Permission: `content:update`. Replaces the value of a field with `privacy: 'hash'` after checking the current one. Values are stored as keyed HMAC-SHA256 digests. OAuth access tokens cannot call this route.

```json
{ "fieldAlias": "access_code", "currentValue": "old-value", "nextValue": "new-value" }
```

All three are non-empty strings. Response `200`: `{ "success": true }`.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `rotate-field-invalid-json`, `rotate-field-invalid-body` | The body is not JSON, or a key is missing or empty |
| `400` | `rotate-field-unknown-field` | The Seed has no such field |
| `400` | `rotate-field-invalid-next` | `nextValue` fails validation |
| `403` | `rotate-field-current-mismatch` | `currentValue` is wrong |
| `409` | `rotate-field-conflict`, `content-unique-conflict` | A concurrent change, or a unique value |
| `422` | `rotate-field-not-hashable`, `rotate-field-not-set` | The field is not hashed, or holds no value |
| `422` | `rotate-field-dangerous-content` | Dangerous markup |
| `429` | `rotate-field-rate-limited` | Too many attempts on this field. Carries `Retry-After` |

## Entry templates {#entry-templates}

A shared, named set of pre-filled values for one Seed. The task is described in [Entry templates](/build/entry-templates).

| Route | Permission | Success |
| --- | --- | --- |
| `GET /api/content/:seed/entry-templates` | `content:read` | `200`, array of summaries |
| `POST /api/content/:seed/entry-templates` | `content:update` | `201`, template |
| `GET /api/content/:seed/entry-templates/:templateId` | `content:update` | `200`, template |
| `PATCH /api/content/:seed/entry-templates/:templateId` | `content:update` | `200`, template |
| `DELETE /api/content/:seed/entry-templates/:templateId` | `content:update` | `204` |
| `GET /api/content/:seed/entry-templates/:templateId/prefill` | `content:create` and `content:read` | `200`, prefill result |
| `POST /api/content/:seed/entry-templates/:templateId/entries` | `content:create` and `content:read` | `201 { id }` |

Body of `POST` and `PATCH`:

```json
{ "name": "Weekly digest", "values": { "title": "Weekly digest", "view_count": 0 } }
```

| Field | Type | Description |
| --- | --- | --- |
| `name` | string | 1 to 80 characters after trimming, unique in the Seed regardless of case |
| `values` | object | Values by field alias, without `slug` and `status`. Defaults to `{}`, and `PATCH` replaces the whole set |

A `PATCH` needs at least one of the two. A Seed holds at most 20 templates. Required fields are not enforced, and other values are validated like an entry write. Hashed fields cannot be pre-filled.

A template:

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "seedSlug": "posts",
  "name": "Weekly digest",
  "values": { "title": "Weekly digest" },
  "concealed": [],
  "createdAt": 1767225600,
  "updatedAt": 1767225600,
  "updatedBy": "8e001bb7-f5f5-49cc-8eca-f985c14a6d90"
}
```

A summary is the same object without `values` and `concealed`. Confidential values are encrypted at rest. Callers without `content:read` and `content:create` see their aliases in `concealed`, and their `PATCH` leaves them untouched.

`prefill` creates nothing:

```json
{
  "values": { "title": "Weekly digest" },
  "issues": [{ "field": "view_count", "expected": "number", "received": "string", "message": "Expected number" }],
  "allValuesDiscarded": false
}
```

Values that no longer fit their field are listed in `issues`, and values of deleted fields are dropped. `allValuesDiscarded` is `true` when none of the stored values survived.

`POST …/entries` takes the body of [Create an entry](#create-entry), or `{}`. A key in the body replaces the template value for that field. The errors of create apply.

A file referenced by a template counts as in use: deleting it answers `409 media_file_in_use`, and entry and Seed purges keep it.

### Date expressions

::: v-pre

| Token | Resolves to |
| --- | --- |
| `{{today}}` | The date in the site timezone, `YYYY-MM-DD` |
| `{{today+N}}`, `{{today-N}}` | That date shifted by `N` days, `N` up to 9999 |
| `{{now}}` | The current instant in UTC, `YYYY-MM-DDTHH:mm:ssZ` |

In a `date` field the expression is the whole value. In a `text` field it can sit inside other text. Other field types refuse it. A `date` field without `format: 'datetime'` takes the date for all three tokens. Write `\{{` (in JSON `"\\{{"`) for a literal `{{`.

:::

Template reads return the expressions as written. `prefill` and `POST …/entries` resolve them at the time of the call. A rejected save answers `content-validation-failed` with `errors[].expected` set to `entry-template-expression`, `entry-template-expression-field` or `entry-template-expression-whole-value`.

### Template errors

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-body`, `content-invalid-json` | The body is not JSON |
| `400` | `content-validation-failed` | A value or date expression is invalid |
| `403` | `content-entry-template-confidential-forbidden` | A confidential value sent without the two permissions |
| `404` | `content-entry-template-not-found` | No such template in this Seed |
| `409` | `content-entry-template-name-taken`, `content-entry-template-limit-reached` | Duplicate name, or 20 templates |
| `422` | `content-invalid-entry-template` | Name length, or an empty `PATCH` |
| `422` | `content-entry-template-unknown-field`, `content-entry-template-restricted-field` | Unknown or restricted alias |
| `422` | `content-dangerous-content` | Dangerous markup |

## Export entries

Moved to [Export](/reference/import-export-api#export).

## Import entries

Moved to [Import](/reference/import-export-api#import).

## Import job status

Moved to [Import job status](/reference/import-export-api#job-status).

## System seeds

Moved to [System seeds](/reference/seed-builder#system-seeds).

## Trash, soft delete and purge {#trash-and-purge}

Moved to [Trash](/reference/drafts-and-trash-api#trash).

### List trash {#list-trash}

Moved to [List trash](/reference/drafts-and-trash-api#list-trash).

## Pending drafts

Moved to [Drafts](/reference/drafts-and-trash-api#drafts).
