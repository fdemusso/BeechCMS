# Internal Content API

All routes require `Authorization: Bearer <access_token>`.

The content engine uses the Botanical Engine to generate optimized SQL queries against relational tables (`content_{slug}`). Consumers interact using **field aliases** defined in the Seed.

---

## List Entries — `GET /api/content/:seed`

Returns a paginated list of entries for a given content type.

**Request**

```http
GET /api/content/progetti?page=1&limit=20&sortBy=created_at&sortDir=desc
Authorization: Bearer eyJ...
```

**Query parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `page` | `number` | `1` | Page number |
| `limit` | `number` | `25` | Items per page (clamped 1–100) |
| `sortBy` | `string` | `created_at` | Field alias or system column (`created_at`, `updated_at`, `slug`). A single-choice `tags` field sorts by option order (alphabetical without options), empty values last; a multiple-choice `tags` field is ignored. |
| `sortDir` | `asc \| desc` | `asc` | Sort direction |
| `search` | `string` | — | Full-text search across content fields and slug |
| `filters` | `string` | — | Serialized JSON string of `QueryFilterGroup[]`. A hidden or masked field answers `400 content-field-not-queryable` unless it sets `policies.filter: true`; `sortBy` follows the same rule with `policies.sort`. |
| `kanbanAxis` | `string` | — | Branch id (`br_XX`) of a kanban axis. Orders rows by their stored board position and switches `filters` to the engine `FilterGroup[]` format. See [Kanban Board](#kanban-board). |

**Response `200 OK` (with query parameters):**

```json
{
  "items": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "slug": "hello-world",
      "status": "published",
      "created_at": 1713600000,
      "updated_at": 1713600000,
      "has_pending_draft": false,
      "data": {
        "title": "Hello World",
        "budget": 5000,
        "published_at": "2024-04-20"
      }
    }
  ],
  "total": 42,
  "page": 1,
  "limit": 20,
  "relations": {}
}
```

> **Note:** Calling `GET /api/content/:seed` without query parameters returns the items array directly (`[...]`). Each item has system columns at the top level and field values only inside `data`, already filtered by visibility policies (`hidden` dropped, `masked` masked). Each item also includes a `has_pending_draft` boolean indicating whether a draft exists in `content_{slug}_drafts`.

> [!NOTE]
> Trashed entries are excluded from this listing. Retrieve them from [`GET /api/content/:seed/trash`](#list-trash).

---

## Export Entries — `GET /api/content/:seed/export`

Streams every matching entry of a content type as a downloadable file, one page at a time. An
export never materializes the full result set in memory: the response body is a `ReadableStream`
paged internally at `DEFAULT_EXPORT_PAGE_SIZE` (500) rows per round-trip.

**Query parameters**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `format` | `csv \| ndjson` | `ndjson` | NDJSON is universal; CSV requires a flat seed (see below). |
| `search` | `string` | — | Full-text search, same semantics as [List Entries](#list-entries). |
| `filters` | `string` | — | Serialized `QueryFilterGroup[]`, same encoding as [List Entries](#list-entries). |

Not supported: `sortBy`, `sortDir`, `page`, `limit`, `kanbanAxis`. Row order is **`id` ascending**,
by contract — export paging relies on a unique, monotonic keyset cursor, so a caller-chosen sort
is not offered. An export is the whole matching set by definition; a paginated subset is
[`GET /api/content/:seed`](#list-entries) with different query parameters.

**The flat-seed rule.** CSV cannot represent a `relation`, `repeater`, `group`, `tags` or `json` branch, or
a `file` branch with `multiple: true` — there is no CSV cell shape for a collection or a nested
document. Requesting `format=csv` on a seed with any such branch returns:

```json
{
  "type": "https://beechcms.dev/problems/content-csv-requires-flat-seed",
  "status": 400,
  "errors": [
    { "field": "tags", "expected": "a scalar branch type", "received": "tags", "message": "..." }
  ]
}
```

`errors[]` names every offending branch. The same seed still exports as `format=ndjson`.

**The row cap.** A synchronous export is bounded by `EXPORT_MAX_ROWS` (operator-configured,
defaulting to 50 000 rows). When the matching row count exceeds the cap, the endpoint refuses
**before the first byte is sent** — never a truncated file — with:

```json
{ "type": "https://beechcms.dev/problems/content-export-too-large", "status": 413 }
```

**Soft delete and field visibility.** Trashed entries are never exported (the engine's default
`trashed: 'active'` applies, exactly as on the list endpoint). Field-visibility policies apply
per row: a branch masked or hidden for the caller on `GET /api/content/:seed` is masked or hidden
in the exported file too.

**Response headers on success**

| Header | Value |
|---|---|
| `Content-Type` | `text/csv; charset=utf-8` or `application/x-ndjson; charset=utf-8` |
| `Content-Disposition` | `attachment; filename="<seed>.<csv\|ndjson>"` |
| `Cache-Control` | `no-store` |

**Permission.** Requires `content:read` on the target seed, exactly as
[List Entries](#list-entries). Not reachable with an OAuth token.

---

## Import Entries — `POST /api/content/:seed/import`

Starts a background import of an already-uploaded file into a content type. The endpoint answers
without reading the file body: it checks the object's existence and size via a `HEAD`, creates a
job record, and enqueues the first chunk. Import is **best-effort, not atomic** — a bad row is
recorded in the job's error report and the rest of the file keeps processing. Import is
**insert-only**: a row carrying an `id` is inserted as a new entry, never used to overwrite an
existing one, and a colliding unique key is a failed row, never an upsert.

**Client flow**

1. `POST /api/upload/presign` — `{ filename, mimeType, sizeBytes }` → `{ uploadUrl, key }`.
2. `PUT <uploadUrl>` with the file body.
3. `POST /api/content/:seed/import` — `{ objectKey: key, format }`.

`POST /api/upload/confirm` is **deliberately skipped**: an import file is not a media asset and
must not enter `media_objects` or the storage counter.

An NDJSON file is presigned as `application/json` or `text/plain` — `application/x-ndjson` is not
in the upload MIME allowlist (`packages/core/src/media/file-types.ts`). The stored content type is
not authoritative: `format` in the import request body is what the importer trusts.

**Request**

```http
POST /api/content/posts/import
Authorization: Bearer eyJ...
Content-Type: application/json

{ "objectKey": "1234567890-a1b2c3d4-posts.ndjson", "format": "ndjson" }
```

| Field | Type | Description |
|---|---|---|
| `objectKey` | `string` | Key of an object already present in the bucket (from the presign/PUT flow). |
| `format` | `csv \| ndjson` | NDJSON is universal; CSV requires a flat seed, same rule as export. |

**Response `202 Accepted`**

```json
{ "jobId": "550e8400-e29b-41d4-a716-446655440000" }
```

Header `Location: /api/content/import-jobs/<jobId>` points at the job status endpoint below.

**Error responses**

| Status | Body `type` | Cause |
|---|---|---|
| `400` | `content-invalid-slug` | Missing `:seed` path param. |
| `404` | `content-seed-not-found` | `:seed` does not match a loaded seed. |
| `400` | `content-invalid-json` | Body is not valid JSON. |
| `400` | `content-import-object-key-required` | `objectKey` missing or blank. |
| `400` | `content-invalid-import-format` | `format` is neither `csv` nor `ndjson`. |
| `400` | `content-csv-requires-flat-seed` | `format: 'csv'` against a seed with a relation, repeater, group, tags, `json`, or multi-file branch. |
| `404` | `content-import-object-not-found` | No object exists at `objectKey`. |
| `413` | `content-import-file-too-large` | Object size exceeds `IMPORT_MAX_BYTES` (default 50 MB). |

Every rejection above happens **before** a job row is created.

**Permission.** Requires `content:create` on the target seed.

---

## Import Job Status — `GET /api/content/import-jobs/:id`

Reads back the state of an import started by the endpoint above. Jobs are stored as ordinary
content entries of the system seed `import_jobs` (hidden from the dashboard sidebar and from the
Content Types page — see [System seeds](#system-seeds)), so this route exists only because the
read authorization rule is narrower than a plain `content:read` grant.

**Response `200 OK`**

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "targetSeed": "posts",
  "format": "ndjson",
  "state": "completed",
  "rowsRead": 5,
  "insertedRows": 5,
  "failedRows": 0,
  "errors": [],
  "createdAt": 1713600000,
  "updatedAt": 1713600030,
  "finishedAt": 1713600030
}
```

`state` is one of `pending | processing | completed | failed`. `errors` holds up to
`MAX_JOB_ERROR_SAMPLES` (100) samples; `failedRows` keeps counting past that cap. `objectKey` and
`createdBy` are never returned — the first is an R2 path, the second a user id, and neither is
needed to act on the report.

**Error responses**

| Status | Body `type` | Cause |
|---|---|---|
| `404` | `content-import-job-not-found` | No job with that id. |
| `403` | `content-import-job-forbidden` | Caller is neither the job's creator nor a holder of `content:create` on its target seed. |

**Permission.** Any authenticated caller may reach the route; the handler makes the exact
creator-or-scope decision. The `import_jobs` seed itself is also reachable through the generic
`GET/POST/PUT/DELETE /api/content/import_jobs` routes, gated at `content:*` on scope `import_jobs`
— true of every seed, not a hole specific to this one.

**Operator task.** Configure an R2 lifecycle rule expiring objects older than 24h on the media
bucket. The consumer deletes the import file on every terminal state; the rule exists only for
jobs abandoned after the queue exhausts its `max_retries`.

---

## System seeds

A **system seed** is a content type the platform itself depends on. Today there is one:
`import_jobs` (job records of the bulk import above). It is a real seed — a row in `seeds`, a
`content_import_jobs` table, read and written through the Botanical Engine — but its slug and
branch aliases are a contract with the import code, so it is not something an editor designs.

**Identification.** By slug, via `SYSTEM_SEED_SLUGS` / `isSystemSeedSlug()` in
`packages/core/src/engine/seeds/system-seeds.ts`. There is no `system` flag on the seed
definition and no column on `seeds`, on purpose: that would need a migration (rewriting the
shipped definition and bumping `seed_meta.registry_version`) to solve a presentation problem.
Other attributes cannot stand in for it:

| Attribute | Why it is not the discriminator |
|---|---|
| `source = 'code'` | User-authored seeds defined in code have it too and must stay manageable. |
| `dashboard.hidden` | Only hides a seed from the sidebar. Users may set it on their own seeds and still need to edit them in the builder. |

**What it affects.**

| Surface | Behaviour |
|---|---|
| `GET /api/seeds` | Omits system seeds. This is the endpoint behind the Content Types page. |
| Dashboard Content Types page | Filters again (defence in depth) and also removes them from the relation-target candidates of the create/edit dialog. |
| Dashboard sidebar | Skips them through their `dashboard: { hidden: true }`. |
| New type creation | Their slugs stay reserved: `POST /api/seeds` still sees the existing row (409 `slug-conflict`), and the page's `takenSlugs` check includes them. |

**What it does not do.**

- `GET /api/seeds/:slug` still returns a system seed by slug, and `GET /api/schema` (the runtime
  registry the engine and the import code read) still contains it. Both are needed for the feature
  to work.
- `GET` routes are not guarded. Mutations are: `PUT`, `DELETE`, branch and destructive routes answer
  409 `seed-system` for every slug in `SYSTEM_SEED_SLUGS`, whatever the seed's `source` (a system seed
  with `source = 'code'` is refused by the same guard, so a copy bootstrapped as `runtime` is protected too).
- Other `useSchema()` consumers (relation pickers, dashboard builder, automation forms, command
  palette) read `/api/schema` and are not filtered. If one becomes a real problem, reuse
  `isSystemSeedSlug()` there rather than adding a second list.

**Adding a system seed.**

1. Add its slug constant and append it to `SYSTEM_SEED_SLUGS` in `system-seeds.ts`; import the
   constant in feature code instead of repeating the string (`IMPORT_JOBS_SLUG` in
   `features/content/import-job.ts` re-exports it).
2. Keep `dashboard: { hidden: true }` in the definition.
3. Bootstrap it from a migration with `INSERT OR IGNORE INTO seeds … 'code'` and bump
   `registry_version`, following `0031_import_jobs_seed.sql`. Keep `source = 'code'`: it is what
   makes the seeds API refuse edits.

---

## Create Entry — `POST /api/content/:seed`

Creates a new content entry. Content fields must be sent flat at the root of the JSON body (not nested under a `data` object).

**Request**

```http
POST /api/content/progetti
Authorization: Bearer eyJ...
Content-Type: application/json

{
  "status": "draft",
  "slug": "my-project",
  "title": "My Project",
  "budget": 15000,
  "cover_image": "https://cdn.example.com/img.jpg"
}
```

**Rules:**
- `status` must be `draft | review | published`.
- `slug` is optional; auto-generated from `displayNameAlias`, `title`, `name`, or a random UUID if absent. A slug is lower-cased, URL-safe, and cut at 80 characters. An explicit `slug` goes through the same rule.
- Keys must match valid aliases defined in the Seed; unknown aliases return `400 Bad Request`.
- Required fields (`required_on_create`) must be provided and non-empty.
- A `repeater` row may omit `_id`: the server generates it. A list with a repeated or malformed `_id` returns `400`.

**Response `201 Created`**

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000"
}
```

**Error responses:**

| Status | Condition |
|---|---|
| `400` | Unknown alias, field type mismatch, missing required field, or malformed JSON |
| `409` | Slug already exists for this content type (`content-slug-conflict`) |
| `422` | Dangerous markup detected in a text or richtext field (`content-dangerous-content`) |

---

## Update Entry — `PUT /api/content/:seed/:id`

Partially updates an existing entry. Only fields present in the payload are updated; omitted fields retain their stored values. Fields sent as `null` are cleared in SQLite. Content fields must be sent flat at the root of the JSON body.

Entries are read with an `_id` on every `repeater` row. Send it back to keep the row's identity, and omit it only for new rows. See [Row identity](/build/schema-modeling#row-identity).

Localized sub-fields of groups and rows are merged per language, and rows without `_id` that would drop translations return `400`. See [Localized sub-fields](/features/localization#localized-sub-fields).

**Request**

```http
PUT /api/content/progetti/550e8400-e29b-41d4-a716-446655440000
Authorization: Bearer eyJ...
Content-Type: application/json

{
  "status": "published",
  "title": "Updated Title",
  "budget": null
}
```

**Response `200 OK`**

```json
{
  "success": true
}
```

---

## Kanban Board {#kanban-board}

A seed supports a kanban board when it has no drafts (`allowDrafts` off) and at least one axis candidate: a `boolean` branch, or a single-choice `tags` branch (`multiple: false`) with `options`. Localized branches are never candidates. `resolveKanbanConfig(seed)` in `@beechcms/core` returns the candidates; `resolveKanbanColumns(branch)` returns the columns.

| Axis | Columns, in order |
|---|---|
| `tags` | One per option, in declared order, carrying the option `color`; then the empty column. |
| `boolean` | `false`, `true`; then the empty column. |

**Reading one column.** Each column is one `GET /api/content/:seed?kanbanAxis=<branchId>&filters=<json>` request, where `filters` is `[kanbanColumnFilter(branch, columnValue)]`, serialized. An axis id that is not a candidate answers `400 content-invalid-kanban-axis`. On a `tags` axis the empty column (`columnValue: null`) selects every entry holding none of the option values: empty entries and entries whose stored value was later removed or renamed in the seed, so no entry falls outside every column.

**Required axis.** When the axis branch has `requiredOnCreate` or `requiredOnUpdate`, the empty column carries `fallback: true`. No valid entry belongs there, so the dashboard shows it only while it holds entries (missing or obsolete values) and never moves or creates an entry into it; `kanban-move` refuses it too.

All write routes below require `content:update` on the seed and answer `{ "success": true }`.

### Move a Card — `PATCH /api/content/:seed/:id/kanban-move`

Writes the card's board position and, for a cross-column move, its axis value in one atomic update.

```http
PATCH /api/content/tickets/550e8400-e29b-41d4-a716-446655440000/kanban-move
Authorization: Bearer eyJ...
Content-Type: application/json

{
  "axisBranchId": "br_02",
  "position": "a0V",
  "axis": { "value": "done" }
}
```

| Field | Type | Description |
|---|---|---|
| `axisBranchId` | `string` | **Required.** Axis branch id. |
| `position` | `string` | **Required.** Fractional-index key of the card in the destination column. |
| `axis` | `{ value: string \| null }` | Cross-column moves only; omit it for a reorder inside one column. `value` is the destination column value, `null` for the empty column. |

The server converts the column value into the entry value (`kanbanColumnEntryValue`): on a `tags` axis `"done"` becomes `["done"]` and `null` becomes `[]`; on a `boolean` axis `"true"`/`"false"` become booleans. The value then goes through the normal update validation.

| Status | `type` | When |
|---|---|---|
| `400` | `content-invalid-body` | `position` or `axisBranchId` missing, or `axis.value` neither a string nor `null`. |
| `400` | `content-invalid-kanban-axis` | `axisBranchId` is not a kanban candidate of this seed. |
| `404` | `content-not-found` | The entry does not exist. |
| `409` | `content-update-conflict` | The entry changed between read and write. |
| `422` | `content-validation-error` | The new axis value fails validation (for example, a value that is not an option), or `axis.value` is `null` on a required axis. |

---

## Delete Entry — `DELETE /api/content/:seed/:id`

Deletes a content entry. **Reversible**: stamps `deleted_at`, renames the slug to `<slug>_old_<ms>` and moves the entry to the [Trash](#trash-and-purge). Junction rows, pending drafts, and R2 media are left untouched so the entry stays restorable whole.

**Query parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `purge` | `"true"` | — | Erases an entry that is already in the Trash: drops the row, cascades junction and draft rows, cleans up R2 media, and appends an event to the deletion ledger. Answers `404 content-not-found` on an entry that is not in the Trash. |

**Cascade behaviour (purge only):** the API extracts media keys from `file`, `json`, `repeater`, and `group` branch values of the deleted entry and issues deletion commands against Cloudflare R2 (`bucket.delete(key)`). If R2 deletion fails, the content row remains deleted (best-effort media cleanup). Images embedded in `<img src="...">` inside `richtext` fields are not parsed during cascade deletion. A key that an entry template still references is skipped, so the template and the entries created from it keep the file. A **soft** delete never touches the bucket.

Both the move to the Trash and the purge run the `beforeDelete` / `afterDelete` lifecycle hooks.

**Request**

```http
DELETE /api/content/progetti/550e8400-e29b-41d4-a716-446655440000
Authorization: Bearer eyJ...
```

**Response `200 OK`**

```json
{
  "success": true,
  "softDeleted": true
}
```

`softDeleted: false` means the entry was purged from the Trash: R2 media were wiped and the erasure was recorded in the ledger.

---

## Trash, Soft Delete & Purge {#trash-and-purge}

Available on every Seed. Conceptual overview, DDL details, and the deletion-ledger design: [Trash, Soft Delete & GDPR Purge](/features/trash).

**Seed guard:** every route in this section returns `404` (`content-seed-not-found`) when the Seed slug is unknown.

**Visibility:** trashed entries are excluded from every other read — the list endpoint, single reads, the Public API, relation expansion, and relation subqueries — by a predicate compiled at the engine's single SQL chokepoint. Only the route below returns them.

---

### List Trash — `GET /api/content/:seed/trash` {#list-trash}

Returns trashed entries, newest deletion first (`ORDER BY deleted_at DESC`).

**Query parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `page` | `number` | `1` | Page number |
| `limit` | `number` | `25` | Items per page (clamped to a maximum of 100) |

Sorting, search, and filtering are deliberately not supported on this route.

**Request**

```http
GET /api/content/orders/trash?page=1&limit=25
Authorization: Bearer eyJ...
```

**Response `200 OK`**

```json
{
  "items": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "slug": "ord-2026-0042",
      "status": "published",
      "created_at": 1713600000,
      "updated_at": 1713600000,
      "deleted_at": 1713686400,
      "data": {
        "reference": "ORD-2026-0042",
        "total": 1250
      }
    }
  ],
  "total": 3,
  "page": 1,
  "limit": 25
}
```

Items use the same envelope as `GET /api/content/:seed` — system columns at the top level plus a `data` object — and run through the same field-visibility policies, so a branch with `policies.visibility: 'masked' | 'hidden'` stays masked here exactly as it is on the main list. `has_pending_draft` is not computed: a trashed entry is not editable.

`deleted_at` is present **only** on rows read through the Trash. A live row never carries the key, so every active payload — Public API and client SDK included — is unchanged.

**Permission:** `content:read` on the Seed scope.

---

### Restore Entry — `POST /api/content/:seed/:id/restore`

Clears `deleted_at` and returns the entry to the active list.

**Request**

```http
POST /api/content/orders/550e8400-e29b-41d4-a716-446655440000/restore
Authorization: Bearer eyJ...
```

**Response `200 OK`**

```json
{
  "success": true,
  "slug": "ord-2026-0042"
}
```

> [!IMPORTANT]
> **The returned `slug` may differ from the original.** On a soft-delete table, trashing an entry frees its slug for reuse. If a live entry claimed it in the meantime, the restore does not fail with a conflict — it renames the restored entry to `{original-slug}-restored-{first 8 chars of the id}` and returns the slug it actually ended up with. The suffix is derived from the entry id, not a timestamp, so a retried restore is idempotent. Always read `slug` from the response rather than assuming the original.

Restore does **not** run the delete lifecycle hooks; it is not a deletion. It logs a content-update activity event and dispatches the `update` automation event.

**Error responses:**

| Status | `type` | Cause |
|---|---|---|
| `400` | `content-invalid-slug-or-id` | Missing seed slug or entry id |
| `404` | `content-seed-not-found` | Seed slug not found |
| `404` | `content-not-found` | No **trashed** entry with that id |

**Permission:** `content:update` on the Seed scope.

---

### Bulk Restore — `POST /api/content/:seed/trash/bulk-restore`

Restores up to 500 trashed entries. Each id reports its own outcome; one failure never aborts the batch, and hooks run per entry.

**Request**

```http
POST /api/content/orders/trash/bulk-restore
Authorization: Bearer eyJ...
Content-Type: application/json

{
  "ids": ["550e8400-e29b-41d4-a716-446655440000", "6ba7b810-9dad-11d1-80b4-00c04fd430c8"]
}
```

**Response `200 OK`**

```json
{
  "succeeded": ["550e8400-e29b-41d4-a716-446655440000"],
  "failed": [
    {
      "id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
      "problem": {
        "status": 404,
        "type": "content-not-found",
        "detail": "not-found"
      }
    }
  ]
}
```

A partial failure still returns `200 OK` — inspect `failed`.

**Error responses:**

| Status | `type` | Cause |
|---|---|---|
| `400` | `content-invalid-json` | Request body is not valid JSON |
| `400` | `bulk-invalid-ids` | `ids` is not a non-empty array of strings |
| `400` | `bulk-size-exceeded` | More than 500 ids |

**Permission:** `content:update` on the Seed scope.

---

### Bulk Purge — `POST /api/content/:seed/trash/bulk-purge`

Irreversibly erases up to 500 entries: rows, cascaded junction and draft rows, attached R2 media, and one ledger event per entry. Same request and response shape as bulk restore (failure `type` is `bulk-purge-error` for non-`404` failures).

**Request**

```http
POST /api/content/orders/trash/bulk-purge
Authorization: Bearer eyJ...
Content-Type: application/json

{
  "ids": ["550e8400-e29b-41d4-a716-446655440000"]
}
```

**Response `200 OK`**

```json
{
  "succeeded": ["550e8400-e29b-41d4-a716-446655440000"],
  "failed": []
}
```

R2 media for every successfully purged entry are deleted best-effort after the batch commits. A key that an entry template still references is skipped, so the template and the entries created from it keep the file.

**Permission:** `content:delete` on the Seed scope.

---

### Reconcile Purges — `POST /api/content/:seed/trash/reconcile`

Operator/compliance route. Pages through the R2 deletion ledger for this Seed and re-erases any entry that is still present in D1 — the case after a database restore resurrected data that a user had already had erased. The external log is the sole source of truth; reconciliation never runs in the other direction. An entry already absent is skipped silently.

**Query parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `limit` | `number` | `100` | Ledger events to scan (clamped to a maximum of 500) |
| `cursor` | `string` | — | Opaque cursor from the previous response's `nextCursor` |

**Request**

```http
POST /api/content/orders/trash/reconcile?limit=100
Authorization: Bearer eyJ...
```

**Response `200 OK`**

```json
{
  "scanned": 100,
  "repurged": ["550e8400-e29b-41d4-a716-446655440000"],
  "nextCursor": "eyJjdXJzb3IiOiIuLi4ifQ"
}
```

`nextCursor` is absent on the last page. The route has no dashboard UI by design.

**Permission:** `content:delete` on the Seed scope.

---

## Entry Templates {#entry-templates}

An entry template is a shared, named set of pre-filled values for one content type. Templates are used through the prefill and create-from-template routes below. Text and date values may hold date expressions, resolved when the template is used (see **Date expressions**).

Entry templates are not Seed Builder seed templates: those scaffold a whole content type, an entry template only holds field values for entries of an existing one.

The dashboard lists a content type's templates in the menu next to **New** for users with `content:read` and `content:create`. Picking one calls `…/prefill` and opens the entry dialog pre-filled. Values listed in `issues` show as field errors, and nothing is created until the user saves. Users with `content:update` also create, edit and delete templates from the same menu. Editing opens the entry dialog in template mode: a name, no required fields, and date fields that also take a typed expression. Confidential fields are shown only to users with `content:read` and `content:create`. Deleting asks for confirmation and is permanent.

| Route | Permission on the seed |
|---|---|
| `GET /api/content/:seed/entry-templates` | `content:read` |
| `POST /api/content/:seed/entry-templates` | `content:update` |
| `GET /api/content/:seed/entry-templates/:templateId` | `content:update` |
| `PATCH /api/content/:seed/entry-templates/:templateId` | `content:update` |
| `DELETE /api/content/:seed/entry-templates/:templateId` | `content:update` |
| `GET /api/content/:seed/entry-templates/:templateId/prefill` | `content:create` and `content:read` |
| `POST /api/content/:seed/entry-templates/:templateId/entries` | `content:create` and `content:read` |

**Request bodies**

```json
{ "name": "Weekly digest", "values": { "title": "Weekly digest", "view_count": 0 } }
```

| Field | Type | Description |
|---|---|---|
| `name` | `string` | Trimmed, 1–80 characters, unique per seed (case-insensitive). On `PATCH`, optional |
| `values` | `object` | Alias-keyed values, the shape of an entry write body without `slug` and `status`. Defaults to `{}`. On `PATCH`, optional and replaces the whole set |

A `PATCH` must carry at least one of `name` and `values`. A content type holds at most 20 entry templates.

**Responses**

The list answers `200` with an array of `EntryTemplateSummary`. `POST` answers `201`, and `GET` and `PATCH` answer `200`, with an `EntryTemplate`. `DELETE` answers `204`.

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

`EntryTemplateSummary` is the same object without `values` and `concealed`. `concealed` lists the aliases of confidential values the caller may not see.

**Using a template**

`GET …/prefill` answers `200` `{ values, issues, allValuesDiscarded }`. Nothing is created.

```json
{
  "values": { "title": "Weekly digest" },
  "issues": [{ "field": "view_count", "expected": "number", "received": "string", "message": "Expected number" }],
  "allValuesDiscarded": false
}
```

- `issues` items have the shape of `content-validation-failed.errors`. Values that no longer fit their field are left out and listed in `issues`. Values of deleted fields are dropped silently.
- `allValuesDiscarded` is true when the template stored values and none survived.

`POST …/entries` takes an entry write body (alias-keyed fields plus optional `slug`, `status`); send `{}` for no overrides. A body key replaces the template value for that field, all locales included. The result is validated and created exactly like `POST /api/content/:seed` and answers `201 { id }`. Required fields and stale template values not overridden fail with `400 content-validation-failed`.

Confidential values are applied decrypted. The caller holds `content:read` and `content:create` by construction.

::: v-pre

**Date expressions**

| Token | Resolves to |
|---|---|
| `{{today}}` | The calendar date in the site timezone, `YYYY-MM-DD` |
| `{{today+N}}`, `{{today-N}}` | The same date shifted by `N` calendar days (`N` ≤ 9999) |
| `{{now}}` | The current instant in UTC, `YYYY-MM-DDTHH:mm:ssZ` |

- **Where they are allowed:** in a `date` field the expression must be the whole value; in a `text` field it may sit inside other text, and each locale of a localized text resolves on its own. Any other field type refuses them, including inside JSON, rich text, repeater and group values.
- **Precision:**

  | Field | `{{today}}` / `{{today±N}}` | `{{now}}` |
  |---|---|---|
  | `text` | date | instant |
  | `date` with `format: 'datetime'` | date | instant |
  | other `date` | date | date |

- **Timezone:** `today` uses `site_settings.timezone` and falls back to UTC when the zone is unknown. `now` is always UTC. Offsets are calendar days, so a daylight-saving change never shifts them.
- **Escape:** `\{{` is a literal `{{`. In JSON it is written `"\\{{"`. It is the only escape. Any other `{{` in a text or date value that is not a date expression is refused.
- **When they resolve:** authoring reads (`GET`, `POST` and `PATCH` responses) return expressions as written. `prefill` and `POST …/entries` resolve them at the moment of the call. Save checks them against the field, so a result that cannot fit (too long, wrong type) is refused with `400`.
- **Errors:** a refused save answers `400 content-validation-failed`, and `errors[].expected` is one of:

  | `expected` | Meaning |
  |---|---|
  | `entry-template-expression` | Malformed placeholder, or a key that is not a date expression. `received` is the offending fragment |
  | `entry-template-expression-field` | A date expression in a field type that takes none. `received` is the field type |
  | `entry-template-expression-whole-value` | A date field holding an expression plus other text |

  If a field changes type after save, `prefill` leaves the value out and lists it in `issues` with the same tokens; `POST …/entries` answers `400` unless the body overrides that field.

```json
{ "name": "Weekly report", "values": { "title": "Weekly report {{today}}", "publish_on": "{{today+7}}" } }
```

:::

`GET …/prefill` on 2026-03-29, site timezone `Europe/Rome`:

```json
{
  "values": { "title": "Weekly report 2026-03-29", "publish_on": "2026-04-05" },
  "issues": [],
  "allValuesDiscarded": false
}
```

**Rules**

- A template may be partial, or empty: required fields are not enforced. Values are validated like an entry write.
- Fields classified `restricted` (hashed) cannot be pre-filled. Aliases the content type lacks, including `slug` and `status`, are refused.
- Confidential values are encrypted at rest. Only a caller holding `content:read` and `content:create` on the seed reads or writes them. Any other caller sees them in `concealed`, and a `PATCH` from such a caller leaves them untouched.
- Values are stored against the field id, so renaming a field never breaks a template. The value of a deleted field disappears on read.
- Hard-deleting a content type deletes its templates. Soft delete keeps them.

**Error responses:**

| Status | `type` | Cause |
|---|---|---|
| `400` | `content-invalid-body` | Body is not JSON |
| `400` | `content-invalid-json` | Body of `POST …/entries` is not JSON |
| `400` | `content-validation-failed` | A value does not fit its field type, or a date expression is invalid or misplaced |
| `403` | `forbidden` (`error`) | Caller lacks `content:create` or `content:read` on the seed (use routes) |
| `403` | `content-entry-template-confidential-forbidden` | Confidential value sent without `content:read` and `content:create` |
| `404` | `content-seed-not-found` | Seed slug not found |
| `404` | `content-entry-template-not-found` | No such template for this seed |
| `409` | `content-entry-template-name-taken` | Another template of the seed has this name |
| `409` | `content-entry-template-limit-reached` | The seed already has 20 templates |
| `422` | `content-invalid-entry-template` | Body fails the schema (name length, empty `PATCH`) |
| `422` | `content-entry-template-unknown-field` | An alias the content type lacks |
| `422` | `content-entry-template-restricted-field` | A restricted field |
| `422` | `content-dangerous-content` | Dangerous markup in a value |

Every create error of `POST /api/content/:seed` also applies to `POST …/entries`.

### Media references

- A file inside a template value counts as referenced. The library's `Unused` filter and every delete path treat it as in use (`409 media_file_in_use`).
- Entry purges (single, bulk, and the retention sweep) and seed purges keep a file that an entry template references.
- Sealed (confidential) values are decrypted for the check; a value that cannot be decrypted fails the check instead of reporting its file unused.
- A file used only by a purged seed's own templates stays in storage and is listed by the library's `Unused` filter.

---

## Rotate Hashed Field — `POST /api/content/:seed/:id/rotate-field`

Updates the value of a field marked with `privacy: 'hash'`. The caller must supply the current plaintext value for verification. The API computes its SHA-256 digest, matches it against the stored value, and writes the SHA-256 digest of the new value.

**Request**

```http
POST /api/content/memberships/550e8400-e29b-41d4-a716-446655440000/rotate-field
Authorization: Bearer eyJ...
Content-Type: application/json

{
  "fieldAlias": "password",
  "currentValue": "old-plaintext-secret",
  "nextValue": "new-plaintext-secret"
}
```

| Field | Type | Description |
|---|---|---|
| `fieldAlias` | `string` | Alias of the branch to rotate (must have `privacy: 'hash'`) |
| `currentValue` | `string` | Current plaintext value |
| `nextValue` | `string` | New plaintext value |

**Response `200 OK`**

```json
{
  "success": true
}
```

**Error responses:**

| Status | `type` | Cause |
|---|---|---|
| `400` | `rotate-field-invalid-body` | Missing or empty `fieldAlias`, `currentValue`, or `nextValue` |
| `400` | `rotate-field-unknown-field` | `fieldAlias` does not exist in the seed |
| `400` | `rotate-field-invalid-next` | `nextValue` fails type validation |
| `401` | — | Missing or invalid JWT |
| `403` | `rotate-field-current-mismatch` | `currentValue` digest does not match stored hash |
| `404` | `content-seed-not-found` | Seed slug not found |
| `404` | `content-not-found` | Entry ID not found |
| `422` | `rotate-field-not-hashable` | Field is not configured with `privacy: 'hash'` |
| `422` | `rotate-field-not-set` | Field has no stored value |

---

## Pending Drafts

Pending drafts allow content editors to stage revisions on published entries without publishing them immediately. Draft revisions are persisted in the mirror table `content_{slug}_drafts`.

**Prerequisite:** The Seed must have `allowDrafts: true`. If `false` or absent, all draft endpoints return `405 Method Not Allowed` (`draft-not-allowed`).

---

### `GET /api/content/drafts`

Returns an aggregated list of all pending drafts across all draft-enabled seeds.

**Request**

```http
GET /api/content/drafts
Authorization: Bearer eyJ...
```

**Response `200 OK`**

```json
{
  "drafts": [
    {
      "seedSlug": "articoli",
      "entryId": "550e8400-e29b-41d4-a716-446655440000",
      "updatedAt": 1713605000
    }
  ]
}
```

---

### `PUT /api/content/:seed/:id/draft`

Creates or updates a pending draft in `content_{slug}_drafts`. Accepts flat alias-keyed field values.

**Request**

```http
PUT /api/content/articoli/550e8400-e29b-41d4-a716-446655440000/draft
Authorization: Bearer eyJ...
Content-Type: application/json

{
  "title": "Titolo aggiornato in bozza",
  "body": { "schemaVersion": 1, "doc": { "type": "doc", "content": [] } }
}
```

**Response `200 OK`**

```json
{
  "success": true
}
```

**Error responses:**

| Status | `type` | Cause |
|---|---|---|
| `400` | `content-invalid-json` | Request body is not valid JSON |
| `400` | `content-validation-failed` | Field validation failed |
| `404` | `content-not-found` | Entry ID not found |
| `405` | `draft-not-allowed` | Seed does not have `allowDrafts: true` |
| `422` | `content-sensitive-field-edit` | Attempted to modify field with `privacy !== 'plain'` |
| `422` | `content-dangerous-content` | Dangerous markup in richtext field |

---

### `GET /api/content/:seed/:id/draft`

Fetches the pending draft row for an entry.

**Request**

```http
GET /api/content/articoli/550e8400-e29b-41d4-a716-446655440000/draft
Authorization: Bearer eyJ...
```

**Response `200 OK`**

```json
{
  "data": {
    "title": "Titolo aggiornato in bozza",
    "body": { "schemaVersion": 1, "doc": { "type": "doc", "content": [] } }
  }
}
```

---

### `POST /api/content/:seed/:id/draft/publish`

Promotes the pending draft to live published content in an atomic Cloudflare D1 batch (`database.batch`), synchronizing relation tables and deleting the draft row.

Publication is guarded by **optimistic concurrency**. When the draft is first created, the draft row records the live entry's `updated_at` in the `live_snapshot_at` system column. At publish time the repository performs a compare-and-set against the live row (`WHERE id = ? AND updated_at = <snapshot>`); if the live entry was written in the meantime — by another editor, a direct API call, a bulk update, or an import — the publish is refused with `409 draft-publish-conflict` **before** any statement of the batch runs. The draft row and the live entry are both left untouched, so nothing is lost: discard the draft and re-open the entry from the current live version.

Drafts created before the column existed carry `live_snapshot_at NULL`, which disables the check and publishes as before.

**Request**

```http
POST /api/content/articoli/550e8400-e29b-41d4-a716-446655440000/draft/publish
Authorization: Bearer eyJ...
```

**Response `200 OK`**

```json
{
  "success": true
}
```

**Response `409 Conflict`** (`Content-Type: application/problem+json`)

```json
{
  "type": "https://beechcms.dev/problems/draft-publish-conflict",
  "title": "Conflict",
  "status": 409,
  "detail": "The live entry was modified after this draft was created. Discard the draft and re-open the entry to start from the current version.",
  "instance": "/api/content/articoli/550e8400-e29b-41d4-a716-446655440000/draft/publish"
}
```

**Error responses:**

| Status | `type` | Cause |
|---|---|---|
| `404` | `content-not-found` | Entry ID not found |
| `404` | `draft-not-found` | No pending draft found for this entry |
| `405` | `draft-not-allowed` | Seed does not have `allowDrafts: true` |
| `409` | `draft-publish-conflict` | The live entry was modified after the draft was created |
| `422` | `relation-target-not-found` | A target record referenced in a draft relation was deleted or is in the Trash |

---

### `DELETE /api/content/:seed/:id/draft`

Discards the pending draft by deleting the mirror row in `content_{slug}_drafts`. The live published entry is untouched.

**Request**

```http
DELETE /api/content/articoli/550e8400-e29b-41d4-a716-446655440000/draft
Authorization: Bearer eyJ...
```

**Response `200 OK`**

```json
{
  "success": true
}
```
