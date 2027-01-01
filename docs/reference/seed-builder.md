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

Takes the whole definition and applies additions: new fields and changed settings. Send existing fields with their `id`. Fields without one get an id. A field you leave out keeps its column, which becomes an [orphan](#orphan-columns). A relation cannot be left out: [drop it](#drop-a-field) instead.

Response `200`: `{ "slug": "books" }`.

| Status | `type` | When |
| --- | --- | --- |
| `404` | `seed-not-found` | Unknown Seed |
| `422` | `alias-rename-not-supported` | Use [rename](#rename-a-field) |
| `422` | `branch-type-change-not-supported` | Use [retype](#change-a-field-type) |
| `422` | `relation-change-not-supported` | `multiple`, `targetSeed` or the [delete rule in force](/features/backrefs#what-ondelete-does) of a relation changed. It needs a data migration. To make a required relation optional, declare `onDelete: 'RESTRICT'` |
| `422` | `relation-removal-not-supported` | A relation is missing from the definition. Use [drop](#drop-a-field) |
| `422` | `validation-failed` | Invalid definition, a [name that collides](/build/schema-modeling#names-that-collide), or a [classification change](/build/field-policies#change-the-classification-of-a-branch) that would leave stored values unreadable |
| `422` | `unique-violates-existing-data` | Active entries share a value of a `unique` Branch, or a slug. The message names the slugs |

When a Branch becomes `confidential` or `restricted`, or an encrypted Branch becomes filterable, this route and `mcp-apply` queue a [repair](#repair-stored-values) of the entries already stored.

`npx beech schema audit` checks a database for past relation changes, see [CLI workflows](/build/cli-workflows).

### Add a field

`POST /api/seeds/:slug/branches`

Body: one field, such as `{ "alias": "published_year", "label": "Published year", "type": "number" }`. Response `200`: `{ "id": "br_03" }`.

### Rebuild search

`POST /api/seeds/:slug/fts/rebuild`

Recreates the full-text index of the Seed and fills it from its entries. Response `200`: `{ "success": true }`.

### Repair stored values

`POST /api/seeds/:slug/privacy-repair`

Rewrites the values that are not stored the way their Branch now asks: it encrypts and hashes values in clear and recomputes blind indexes, in the content table, the drafts and the Trash. It does not change `updated_at`. A second run finds nothing left to rewrite.

Body: `{}`, or `{ "dryRun": true }` to count what would change and write nothing. Response `202`: `{ "jobId": "...", "status": "pending" }`. The Worker runs the job in small steps from its queue and resumes it from the cron trigger.

| Status | `type` | When |
| --- | --- | --- |
| `404` | `seed-not-found` | No active Seed with this slug |
| `409` | `privacy-repair-pending` | A repair of this Seed is already running |
| `503` | `privacy-not-configured` | `PRIVACY_MASTER_KEY` is not set |

| Stored value | What the job does |
| --- | --- |
| `v1:` ciphertext the key opens, in an encrypted Branch | Recomputes the blind index |
| `v1:` value the key cannot open | Reports it and leaves it |
| Any other value in an encrypted Branch | Encrypts it |
| 64 hex characters in a hashed Branch | Treats it as a digest and reports it |
| Any other value in a hashed Branch | Hashes it |
| Any value of an encrypted Branch with `filter: false` | Removes the blind index |

The activity log quotes an entry by its `title`, `name` or `displayNameAlias` Branch. If one of them is encrypted, hashed, masked or hidden, the job replaces every title stored for the entries of the Seed with the entry id, and deletes no log row. A log row of a public submission is matched only while its entry exists.

If the Seed holds ciphertext and the key opens none of it, the job fails with `wrong_key` before it writes anything. A dry run does not detect collisions of `unique` values.

### Read a repair

`GET /api/seeds/:slug/privacy-repair`

Returns the latest job of the Seed, or `404 privacy-repair-not-found`.

| Field | Meaning |
| --- | --- |
| `phase` | `ddl`, `drafts`, `live`, `fts`, `done` or `failed` |
| `dryRun` | Whether the job writes |
| `scannedCount`, `updatedCount` | Rows read, and rows rewritten or that a dry run would rewrite |
| `error` | `null`, or `wrong_key`, `not_configured`, `seed_not_found` or `step_failed` |
| `report.fields` | Per Branch: `encrypted`, `hashed`, `indexed`, `unindexed` |
| `report.rebuiltColumns` | `table.alias` of each protected boolean column the job replaced, or would replace |
| `report.redactedLogTitles` | Activity log titles replaced, or that would be replaced. Absent when no title source is protected |
| `report.issues` | Findings by kind, each with `count` and up to 200 `entries` of `{ "id", "alias", "table" }` |

The report holds entry ids and aliases, never values.

| Issue | Meaning |
| --- | --- |
| `unreadable` | A `v1:` value the key cannot open |
| `collision` | A `unique` value another entry holds. An encrypted value is encrypted without its blind index, a hashed value is left as it is |
| `skipped` | Written by someone else while the job ran |
| `already_hashed` | Taken to be a digest |
| `slug_exposure` | The entry slug contains the value of a protected or masked Branch. The job does not change slugs |
| `masked_value` | A masked Branch holds the mask itself instead of a value |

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

A background job collects the media files, drops the tables and removes the files. With the tables it drops every foreign key that points at the Seed: its relations to itself, and the columns and junction tables that removed relations left in other Seeds.

`GET /api/seeds/purges/:id` returns `{ id, slug, phase, stagedCount, purgedCount }`, where `phase` is `live`, `drafts`, `purging`, `done` or `failed`. Files that another Seed's entry template references are kept. If dropping the tables fails, the Seed returns to its previous status. Creating the slug again while cleanup is pending answers `409 seed-purge-pending`. An unknown job answers `404 seed-purge-not-found`.

### Drop a field

`DELETE /api/seeds/:slug/branches/:branchId`

Drops the column and its data, or the junction table of a multi-relation. Response `200`: `{ "success": true }`.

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

`GET /api/seeds/:slug/orphans` returns `{ "orphans": ["old_isbn"] }`, the columns and multi-relation junction tables that no field defines. A junction table is listed under the alias of its field.

While an orphan relation has `onDelete: "RESTRICT"`, the entries it links to cannot be deleted permanently. Drop the orphan to free them.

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
| `definitionChanged` | `false` when applying would change no Branch. `statements` can hold `CREATE INDEX IF NOT EXISTS` even then |
| `ftsRebuildNeeded` | `true` when applying rebuilds the full-text index, also with an unchanged definition |
| `changedBranches` | Aliases of new or changed fields |
| `expectedVersion` | Send it to apply |

### Apply

`POST /api/seeds/:slug/mcp-apply`

Additive changes only. Body: `candidate`, `expectedVersion` and optionally `planId`. Response `200`: `{ "slug": "books", "newVersion": 5, "ftsRebuilt": false }`, plus `warning` if the search rebuild failed or the [repair](#repair-stored-values) could not be queued.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `invalid-json` | Bad body or non-integer `expectedVersion` |
| `409` | `conflict` | The schema changed since the plan |
| `422` | `destructive-change-not-supported` | Use the destructive routes |
| `422` | `validation-failed` | Invalid definition, a [name that collides](/build/schema-modeling#names-that-collide), or a [classification change](/build/field-policies#change-the-classification-of-a-branch) that would leave stored values unreadable |
| `422` | `unique-violates-existing-data` | Active entries share a value of a `unique` Branch, or a slug. The message names the slugs |

## Form layout

`PUT /api/schema/:slug/layout` stores the entry form layout of a Seed, and `DELETE /api/schema/:slug/layout` removes it. Both need `manage_seeds`. They answer `{ "ok": true }`, with the stored `layout` on `PUT`. Errors: `404 seed-not-found`, `400 invalid-json`, `422 invalid-layout`.

`GET /api/schema` returns the Seeds you can read, each with its stored layout.

## System Seeds

A system Seed is a content type that a feature depends on. The only one is `import_jobs`, which holds the [import jobs](/reference/import-export-api#job-status).

- `GET /api/seeds` and the Dashboard do not list it. `GET /api/seeds/:slug` and `GET /api/schema` include it.
- Its slug is reserved: creating it answers `409 slug-conflict`.
- Every change through these routes answers `409 seed-system`.
