---
title: Seed Builder API
description: Routes under /api/seeds that create content types and change their tables.
type: reference
---

# Seed Builder API

These routes create and change Seeds, and with them the database tables. The Dashboard's **Content Types** page uses them.

Every route needs `Authorization: Bearer <access_token>` and `manage_seeds`, see [Roles and permissions](/manage/roles-permissions). Errors are [problem details](/reference/error-model).

A schema change is written together with the schema version in one batch, so a failure leaves nothing changed. If another change commits first, the request answers `409 conflict`: reload and retry.

## Ownership

| Seed | Changes answer |
| --- | --- |
| Defined in `beech.schema.ts` (`source: "code"`) | `409 seed-manifest-owned`. Edit the file and apply it |
| [System Seed](#system-seeds) | `409 seed-system` |

## Read

### List Seeds

`GET /api/seeds`

Returns every Seed record except system Seeds. The `X-Schema-Version` header holds the schema version.

```json
[
  {
    "slug": "posts",
    "definition": { "slug": "posts", "label": "Post", "labelPlural": "Posts", "displayNameAlias": "title", "branches": [] },
    "status": "active",
    "source": "runtime",
    "createdAt": 1709670000000,
    "updatedAt": 1709670000000
  }
]
```

### Get a Seed

`GET /api/seeds/:slug`

Returns one record, or `404 seed-not-found`.

## Create and extend

### Create a Seed

`POST /api/seeds`

Creates the content table and what the definition needs: draft, search and relation tables.

```json
{
  "slug": "books",
  "label": "Book",
  "labelPlural": "Books",
  "displayNameAlias": "title",
  "allowDrafts": true,
  "branches": [{ "alias": "title", "label": "Title", "type": "text", "requiredOnCreate": true }]
}
```

The definition format is in [Schema modeling](/build/schema-modeling). Without `displayNameAlias`, the first text field is used. Response `201`: `{ "slug": "books" }`.

Errors: `400` for a malformed body or slug, `409 slug-conflict`, `409 seed-purge-pending`, and `422 validation-failed`.

### Update a Seed

`PUT /api/seeds/:slug`

Takes the whole definition and applies additions: new fields and changed settings. Send existing fields with their `id`. Fields without one get an id. A field you leave out keeps its column, which becomes an [orphan](#orphan-columns).

Response `200`: `{ "slug": "books" }`.

| Status | `type` | When |
| --- | --- | --- |
| `404` | `seed-not-found` | Unknown Seed |
| `422` | `alias-rename-not-supported` | Use [rename](#rename-a-field) |
| `422` | `branch-type-change-not-supported` | Use [retype](#change-a-field-type) |
| `422` | `relation-change-not-supported` | `multiple`, `targetSeed` or `onDelete` of a relation changed. It needs a data migration |
| `422` | `validation-failed` | Invalid definition |

`npx beech schema audit` checks a database for past relation changes, see [CLI workflows](/build/cli-workflows).

### Add a field

`POST /api/seeds/:slug/branches`

Body: one field, such as `{ "alias": "published_year", "label": "Published year", "type": "number" }`. Response `200`: `{ "id": "br_03" }`.

### Rebuild search

`POST /api/seeds/:slug/fts/rebuild`

Recreates the full-text index of the Seed and fills it from its entries. Response `200`: `{ "success": true }`.

## Destructive changes

Each of these needs a `confirm` string in a JSON body. A missing or wrong value answers `confirmation-required`.

| Route | `confirm` |
| --- | --- |
| `DELETE /api/seeds/:slug/hard` | `<slug>` |
| `DELETE /api/seeds/:slug/branches/:branchId` | `<slug>.<alias>` |
| `PATCH /api/seeds/:slug/branches/:branchId/rename` | `<slug>.<alias>` (current alias) |
| `PATCH /api/seeds/:slug/branches/:branchId/retype` | `<slug>.<alias>` |
| `DELETE /api/seeds/:slug/orphans/:column` | `<slug>.<column>` |

### Delete a Seed

`DELETE /api/seeds/:slug`

Hides the content type and keeps its tables and entries. Needs no confirmation. Response `200`: `{ "success": true }`. Answers `409 seed-referenced` while another Seed has a relation to it.

### Delete a Seed permanently

`DELETE /api/seeds/:slug/hard`

Irreversible. Works on active and deleted Seeds, and refuses with `409 seed-referenced` like the soft delete. Response `202`, with a `Location` header:

```json
{ "jobId": "...", "status": "pending" }
```

A background job collects the media files, drops the tables and removes the files.

::: warning
The job needs a queue consumer or a `scheduled` handler. A project scaffolded with 0.13.2 has neither, so the job does not progress.
:::

`GET /api/seeds/purges/:id` returns `{ id, slug, phase, stagedCount, purgedCount }`, where `phase` is `live`, `drafts`, `purging`, `done` or `failed`. Files that another Seed's entry template references are kept. If dropping the tables fails, the Seed returns to its previous status. Creating the slug again while cleanup is pending answers `409 seed-purge-pending`. An unknown job answers `404 seed-purge-not-found`.

### Drop a field

`DELETE /api/seeds/:slug/branches/:branchId`

Drops the column and its data. Response `200`: `{ "success": true }`.

### Rename a field

`PATCH /api/seeds/:slug/branches/:branchId/rename`

```json
{ "newAlias": "author_name", "confirm": "books.author" }
```

The field keeps its id, and the search index is rebuilt. Response `200`: `{ "success": true, "affectedAutomations": [] }`, listing automations that still use the old alias.

### Change a field type

`PATCH /api/seeds/:slug/branches/:branchId/retype`

```json
{ "newType": "number", "confirm": "books.price" }
```

Converts the column values. Changing to or from `repeater` or `group` answers `422 retype-not-supported`. Response `200`: `{ "success": true }`.

### Orphan columns

`GET /api/seeds/:slug/orphans` returns `{ "orphans": ["old_isbn"] }`, the columns that no field defines.

`DELETE /api/seeds/:slug/orphans/:column` drops one of them. Response `200`: `{ "success": true }`. A column that is not an orphan answers `404 orphan-not-found`.

## Plan and apply

These two routes take a complete definition as `candidate`. The [MCP server](/reference/mcp-server) and schema tooling use them.

### Plan

`POST /api/seeds/:slug/mcp-plan`

Changes nothing.

```json
{ "candidate": { "slug": "books", "label": "Book", "labelPlural": "Books", "displayNameAlias": "title", "branches": [] } }
```

Response `200`:

```json
{
  "slug": "books",
  "classification": "additive",
  "requiresConfirmation": false,
  "applicable": true,
  "blockedReasons": [],
  "statements": ["ALTER TABLE content_books ADD COLUMN pages REAL;"],
  "definitionChanged": true,
  "changedBranches": ["pages"],
  "ftsRebuildNeeded": false,
  "expectedVersion": 4,
  "issues": []
}
```

| Field | Meaning |
| --- | --- |
| `classification` | `create`, `additive` or `destructive` |
| `definitionChanged` | `false` when applying would change nothing. `statements` can hold `CREATE INDEX IF NOT EXISTS` even then |
| `changedBranches` | Aliases of new or changed fields |
| `expectedVersion` | Send it to apply |

### Apply

`POST /api/seeds/:slug/mcp-apply`

Additive changes only. Body: `candidate`, `expectedVersion` and optionally `planId`. Response `200`: `{ "slug": "books", "newVersion": 5, "ftsRebuilt": false }`, plus `warning` if the search rebuild failed.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `invalid-json` | Bad body or non-integer `expectedVersion` |
| `409` | `conflict` | The schema changed since the plan |
| `422` | `destructive-change-not-supported` | Use the destructive routes |
| `422` | `validation-failed` | Invalid definition |

## Form layout

`PUT /api/schema/:slug/layout` stores the entry form layout of a Seed, and `DELETE /api/schema/:slug/layout` removes it. Both need `manage_seeds`. They answer `{ "ok": true }`, with the stored `layout` on `PUT`. Errors: `404 seed-not-found`, `400 invalid-json`, `422 invalid-layout`.

`GET /api/schema` returns the Seeds you can read, each with its stored layout.

## System Seeds

A system Seed is a content type that a feature depends on. The only one is `import_jobs`, which holds the [import jobs](/reference/import-export-api#job-status).

- `GET /api/seeds` and the Dashboard do not list it. `GET /api/seeds/:slug` and `GET /api/schema` include it.
- Its slug is reserved: creating it answers `409 slug-conflict`.
- Every change through these routes answers `409 seed-system`.
