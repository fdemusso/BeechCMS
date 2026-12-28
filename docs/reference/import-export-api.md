---
title: Import and export API
description: Routes that export the entries of a Seed as CSV or NDJSON and import a file in the background.
type: reference
---

# Import and export API

Export streams the entries of a Seed as a file. Import reads an uploaded file and inserts its rows in the background.

Both need `Authorization: Bearer <access_token>`, and errors are [problem details](/reference/error-model) unless noted. See [Roles and permissions](/manage/roles-permissions) for the permissions.

CSV works only for a flat Seed: no `relation`, `repeater`, `group`, `tags` or `json` field and no multiple `file` field. Otherwise `format=csv` answers `400 content-csv-requires-flat-seed`, with the fields in `errors[]`. NDJSON works for every Seed.

## Export {#export}

`GET /api/content/:seed/export`

Permission: `content:read`.

| Parameter | Default | Description |
| --- | --- | --- |
| `format` | `ndjson` | `ndjson` or `csv` |
| `search` | | As in [List entries](/reference/internal-content#list-entries) |
| `filters` | | As in [List entries](/reference/internal-content#list-entries) |
| `safe` | | `1` or `true` prefixes CSV cells that a spreadsheet would read as formulas with `'`. Such a file is not suited to re-import |
| `confidential` | | `include` adds the `confidential` Branches to the file, with their values unencrypted |

The response holds every matching active entry, ordered by `id`. Sorting and paging are not available.

`restricted`, masked and hidden Branches are never exported: the file has no column or key for them. `confidential` Branches are left out too, unless you send `confidential=include`. Each of them is then written as `confidential:<alias>`, which tells an import where the value came from. See [Protected fields](/features/confidential-data).

Every export is recorded in the activity log with the format, whether `search` or `filters` narrowed it, the number of entries and the aliases of the `confidential` Branches in the file. Values are not recorded.

| Header | Value |
| --- | --- |
| `Content-Type` | `text/csv; charset=utf-8` or `application/x-ndjson; charset=utf-8` |
| `Content-Disposition` | `attachment; filename="posts.csv"` |
| `Cache-Control` | `no-store` |

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-export-format` | Unknown `format` |
| `400` | `content-csv-requires-flat-seed` | See above |
| `400` | `content-field-not-queryable` | `filters` names a concealed field |
| `413` | `content-export-too-large` | More rows match than [`EXPORT_MAX_ROWS`](/reference/configuration), 50000 by default. Nothing is sent |

## Import {#import}

The rows are inserted by a background job. Without the [queue handler](/reference/app-config), the request answers `202` but the job stays `pending`.

Hooks do not run on imported rows.

Importing takes three requests.

1. Ask for an upload URL. This needs `media:upload`.

   `POST /api/upload/presign`

   ```json
   { "purpose": "import", "filename": "posts.ndjson", "mimeType": "application/json", "sizeBytes": 2048 }
   ```

   Response `200`: `{ "uploadUrl": "...", "key": "imports/<userId>/...", "expiresIn": 900 }`. For NDJSON use the MIME type `application/json` or `text/plain`, for CSV `text/csv`. Its errors use the `{ "error": "..." }` shape, see the [media engine](/reference/media-engine).

2. `PUT` the file to `uploadUrl`. Do not call `/api/upload/confirm`: an import file is not a media file.

3. Start the job.

### Start an import

`POST /api/content/:seed/import`

Permission: `content:create`.

```json
{ "objectKey": "imports/<userId>/...", "format": "ndjson" }
```

`objectKey` is the `key` from step 1, and `format` is `ndjson` or `csv`. Response `202`: `{ "jobId": "550e8400-e29b-41d4-a716-446655440000" }`, with `Location: /api/content/import-jobs/<jobId>`.

| Status | `type` | When |
| --- | --- | --- |
| `404` | `content-seed-not-found` | Unknown Seed |
| `400` | `content-invalid-json` | The body is not JSON |
| `400` | `content-import-object-key-required` | `objectKey` is missing |
| `403` | `content-import-object-forbidden` | The key is not one you presigned with `purpose: "import"` |
| `400` | `content-invalid-import-format` | Unknown `format` |
| `400` | `content-csv-requires-flat-seed` | See above |
| `404` | `content-import-object-not-found` | Nothing was uploaded at the key |
| `413` | `content-import-file-too-large` | The file exceeds [`IMPORT_MAX_BYTES`](/reference/configuration), 50 MiB by default |
| `500` | `content-import-jobs-seed-missing` | The `import_jobs` system Seed is missing |

### Import rules

- Import only inserts. `id`, `created_at`, `updated_at` and `deleted_at` in the file are ignored.
- A row that fails is recorded and the rest of the file continues.
- Rows without a `status` become drafts. Defaults and required fields apply.
- The schema decides what is protected, not the file: a value for a `confidential` Branch is encrypted and one for a `restricted` Branch is hashed, whether the column is named `<alias>` or `confidential:<alias>`.
- The `confidential:` prefix is accepted only on an encrypted or hashed Branch, and never next to the same alias without it. In CSV such a header fails the job before any row is read; in NDJSON only the lines that carry it fail.
- A Seed with encrypted or hashed Branches needs `PRIVACY_MASTER_KEY`. Without it the job fails before the first row.
- An empty CSV cell and an NDJSON `null` count as an absent value.
- In CSV, `number` cells are read as numbers, and `true` and `false` in a `boolean` column as booleans.
- The file is deleted when the job completes or fails. A job the queue gives up on leaves it behind, so add an R2 lifecycle rule that expires objects under `imports/` after 24 hours.

## Import job status {#job-status}

`GET /api/content/import-jobs/:id`

Available to the user who started the job and to users with `content:create` on the target Seed.

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "targetSeed": "posts",
  "format": "ndjson",
  "state": "completed",
  "rowsRead": 5,
  "totalRows": 5,
  "insertedRows": 4,
  "failedRows": 1,
  "errors": [{ "row": 3, "code": "duplicate_slug", "message": "...", "field": "slug" }],
  "createdAt": 1713600000,
  "updatedAt": 1713600030,
  "finishedAt": 1713600030
}
```

| Field | Values |
| --- | --- |
| `state` | `pending`, `processing`, `completed`, `failed` |
| `totalRows`, `finishedAt` | `null` while unknown |
| `errors` | At most 100 samples, while `failedRows` keeps counting. `field` is optional |
| `errors[].code` | For a row: `dangerous_content`, `validation_failed`, `duplicate_slug`, `duplicate_value`, `insert_failed`, `unterminated_quote`, `column_count_mismatch`, `confidential_prefix_not_allowed`, `duplicate_column`. For the job: `seed_not_found`, `privacy_not_configured`, `confidential_prefix_not_allowed`, `duplicate_column`, `object_missing`, `queue_unavailable` |

Errors: `404 content-import-job-not-found` and `403 content-import-job-forbidden`.
