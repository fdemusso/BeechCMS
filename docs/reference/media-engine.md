# Media Engine

BeechCMS implements a storage layer designed for Cloudflare R2 and S3-compatible object storage (MinIO). In the primary architecture, the Worker acts as a gatekeeper (authenticating, validating, and presigning), while the client uploads binaries directly to storage via presigned SigV4 URLs.

For environments where S3 credentials are unavailable, BeechCMS also provides an automatic fallback route (`POST /api/upload`, multipart/form-data) that streams bytes directly through the Worker.

**Client upload sequence (Presigned SigV4):**

```
1. POST /api/upload/presign  →  { uploadUrl, key, expiresIn }
2. PUT <uploadUrl> (direct to R2/S3)  →  200 OK
3. POST /api/upload/confirm  →  { url }
```

---

## Presign — `POST /api/upload/presign`

Generates an AWS Signature V4 presigned PUT URL (TTL 900 s) for direct client-to-storage uploads. Requires JWT authentication.

**Request**

```http
POST /api/upload/presign
Authorization: Bearer eyJ...
Content-Type: application/json

{
  "filename": "photo.jpg",
  "mimeType": "image/jpeg",
  "sizeBytes": 204800
}
```

**Response `200 OK`**

```json
{
  "uploadUrl": "https://<bucket>.r2.cloudflarestorage.com/1717000000-a1b2c3d4-photo.jpg?X-Amz-Signature=...",
  "key": "1717000000-a1b2c3d4-photo.jpg",
  "expiresIn": 900
}
```

Generated keys follow the pattern: `${timestamp}-${randomSuffix}-${sanitizeFilename(filename)}`, where `randomSuffix` is an 8-character random string preventing collision.

**Error responses:**

| Status | Body | Condition |
|---|---|---|
| `400` | `{ "error": "filename is required" }` | Missing filename |
| `400` | `{ "error": "mimeType is required" }` | Missing MIME type |
| `400` | `{ "error": "sizeBytes must be a positive number" }` | Missing or invalid file size |
| `400` | `{ "error": "File too large. Max <N> bytes" }` | Size exceeds configured limit |
| `400` | `{ "error": "File type not allowed" }` | MIME type not accepted |
| `501` | `{ "error": "presigned_urls_require_s3_credentials" }` | Running native R2 without S3 API credentials |
| `503` | `{ "error": "storage_not_configured" }` | Storage unconfigured (`NullBucket`) |

**Size limits:**
- Default: **50 MB** (`DEFAULT_MAX_UPLOAD_BYTES`)
- Configurable via `MAX_UPLOAD_BYTES` env var / secret
- Hard cap: **500 MB** (`ABSOLUTE_MAX_UPLOAD_BYTES`)

---

## Direct Upload Fallback — `POST /api/upload`

Multipart form-data fallback route. Used automatically by the dashboard client when S3 presigning is not configured on the Worker.

**Request**

```http
POST /api/upload
Authorization: Bearer eyJ...
Content-Type: multipart/form-data

[file binary payload]
```

**Response `200 OK`**

```json
{
  "url": "https://api.beech.local/api/media/1717000000-a1b2c3d4-photo.jpg"
}
```

---

## Confirm — `POST /api/upload/confirm`

Verifies that the object was written to storage via `HEAD`, validates physical byte size and MIME type, registers metadata in `media_objects`, and updates storage counters. **Idempotent**: subsequent confirm calls on the same key return 200 without duplicating tracking or stats.

**Request**

```http
POST /api/upload/confirm
Authorization: Bearer eyJ...
Content-Type: application/json

{ "key": "1717000000-a1b2c3d4-photo.jpg", "folderId": null }
```

`folderId` is optional: a folder id files the upload there, `null` or absent files it at the root. Re-confirming a registered key answers 200 and never moves it.

**Response `200 OK`**

```json
{ "url": "https://api.beech.local/api/media/1717000000-a1b2c3d4-photo.jpg?kid=default&exp=1767227400&sig=…" }
```

The URL carries a read grant (`kid`, `exp`, `sig`): a just-uploaded file is private until a public field of a published entry references it. Save it as returned; the API stores it without the grant.

**Error responses:**

| Status | Body | Condition |
|---|---|---|
| `400` | `{ "error": "key is required" }` | Missing key field |
| `400` | `{ "error": "Invalid key format" }` | Path traversal (`..`) or malformed key format |
| `400` | `{ "error": "File too large. Max <N> bytes" }` | Storage HEAD size exceeds cap |
| `400` | `{ "error": "File type not allowed" }` | Storage HEAD MIME type disallowed |
| `404` | `{ "error": "Object not found in storage" }` | Object missing from bucket |
| `404` | `{ "error": "media_folder_not_found" }` | `folderId` names no folder. Nothing is registered or counted, and the object stays in storage so the client can confirm again elsewhere. |

---

## Download URL — `GET /api/upload/download-url/:key`

Generates a presigned read URL with a 900-second TTL for private assets.

**Access Control:** Requires `media:read` at `*`. There is no ownership check: any holder may download any tracked file.

**Response `200 OK`**

```json
{ "downloadUrl": "https://...", "expiresIn": 900 }
```

---

## Media Serving — `GET /api/media/:key`

Streams files from Cloudflare R2 / MinIO. Does not require authentication: who may read a file is decided by the content that references it ([Who can read a file](/features/media-engine#who-can-read-a-file)).

**Access**

| File | Request | Response |
|---|---|---|
| Public (a public field of a published entry references it) | any | `200`, `Cache-Control: public, max-age=31536000, immutable` |
| Private (every other registered file) | valid `kid` + `exp` + `sig` grant | `200`, `Cache-Control: private, max-age=<seconds left>` |
| Private | no grant, an expired one, one minted for another file, or one signed with a key that is no longer configured | `404`, `Cache-Control: no-store` |
| Not registered in `media_objects` | any | `404` |

A private file answers exactly like a missing one, so the route never confirms that a key exists. Grants are minted only by the authenticated API, which adds them to every media URL in its JSON responses; they last 15 to 30 minutes and are HMAC signatures made with the keys of `MEDIA_SIGNING_KEYS` (by default one key derived from `JWT_SECRET`); see [Rotating the signing keys](/features/media-engine#rotating-the-signing-keys).

| Parameter | Values | Notes |
|---|---|---|
| `kid` | key id | Id of the signing key that signed the grant; the signature covers it. |
| `exp` | unix seconds | Expiry of the grant. |
| `sig` | base64url | Signature of `kid`, the file key and `exp`. All three are ignored for a public file. |

With no transform query, a public file is served exactly as before. Adding `preset` transforms the image at the edge through the Cloudflare Images binding — every legal variant is a pre-registered, named preset; no client-supplied number ever reaches the transformer.

**Query contract**

| Parameter | Values | Default | Notes |
|---|---|---|---|
| `preset` | any catalog preset name | — | Required to trigger a transform. Unknown name → `400 media_preset_unknown`. |
| `format` | `original`, `webp`, `jpeg` | `original` | Requires `preset`. |
| `quality` | `low`, `medium`, `high` (→ 60 / 82 / 92) | `medium` | Requires `preset`. |

Any of `w`, `h`, `width`, `height`, `fit`, `q` in the query → `400 media_param_forbidden`. These free-form parameters are never accepted, never ignored: a fixed, pre-registered preset catalog is the anti-abuse mechanism, since the set of possible variants per asset (`|catalog| × 3 formats × 3 qualities`) is bounded at deploy time.

**Default preset catalog**

| Preset | Kind | Dimensions |
|---|---|---|
| `thumbnail` | crop | 200×200 |
| `avatar` | crop | 128×128 |
| `card` | crop | 400×300 |
| `og-image` | crop | 1200×630 |
| `hero` | crop | 1920×800 |
| `w-320` … `w-5120` | scale (`fit=scale-down`, never upscales) | 320, 480, 640, 768, 1024, 1280, 1536, 1920, 2560, 3840, 5120 |

**Errors**

| Code | Status | Trigger |
|---|---|---|
| `media_param_forbidden` | 400 | A discarded free-form parameter (`w`, `h`, `width`, `height`, `fit`, `q`) is present |
| `media_param_duplicated` | 400 | `preset`, `format` or `quality` repeated |
| `media_preset_required` | 400 | `format`/`quality` given without `preset` |
| `media_format_invalid` | 400 | `format` outside `original`/`webp`/`jpeg` |
| `media_quality_invalid` | 400 | `quality` outside `low`/`medium`/`high` |
| `media_preset_unknown` | 400 | `preset` not in the active catalog |
| `media_not_transformable` | 400 | Source MIME is not jpeg/png/gif/webp |
| `media_dimension_exceeded` | 400 | A scale preset's derived output would exceed `MEDIA_MAX_DIMENSION` on either side |
| `media_preset_catalog_invalid` | 500 | `MEDIA_PRESETS` is malformed (fails closed) |
| `media_transform_failed` | 502 | The Images binding rejected the probe or the transform |

**Caching:** A transformed variant of a public file carries `Cache-Control: public, max-age=31536000, immutable` and a strong `ETag` (`"mv1-…"`, derived from the source key, its size, the canonical request and the preset's *definition* — not just its name — so redefining a preset never serves a stale variant under the same name). A matching `If-None-Match` answers `304`. Parameter order never changes the ETag or the edge-cache key: both are derived from the canonical query. The edge Cache API (`caches.default`) is keyed on that same canonical query, and a cache hit is revalidated with a metadata-only `bucket.head()` so a variant can never outlive its deleted source. A variant of a private file is served with the `private` `Cache-Control` of its grant and never read from or written to the edge cache; the access check runs before the edge cache, so a variant cached while its file was public is not served once the file is private.

Without the `IMAGES` binding, a preset request passes the original through unmodified: `200`, `X-Beech-Media-Transform: passthrough-unsupported`, `Cache-Control: no-store`, no `ETag`, and nothing is written to the edge cache — an immutable passthrough would otherwise pin the untransformed original under the variant URL for a year, in every browser or CDN that saw it before the binding was enabled.

> **Operator note:** Do not redefine a preset under an existing name — browsers that already hold the old variant keep it (`immutable`). Add a new name instead.

**Stored XSS Prevention:** Active content types (`image/svg`, `text/`, `application/xml`, `application/xhtml`, `application/javascript`) are forced to download as `Content-Type: application/octet-stream` with `Content-Disposition: attachment` and `Content-Security-Policy: default-src 'none'; sandbox`.

**CDN Acceleration:** When `MEDIA_CDN_URL` is configured, media URLs become `${MEDIA_CDN_URL}/api/media/<key>` and the CDN's origin must be this Worker (forward `/api/media/*` unchanged, without stripping or rewriting the query: grants travel in `exp` and `sig`). The Worker keeps deciding per request: a public file is served `public, max-age=31536000, immutable` and cached by the CDN; a private file needs a grant, answers `private` and is not stored by a shared cache; a request without a valid grant is `404` with `no-store`. The authenticated API adds and strips grants on CDN-form URLs exactly as on Worker-form ones. Keep `MEDIA_CDN_URL` an origin (no path prefix).

A CDN whose origin is the bucket is unsupported: it serves private files without the access check.

**CDN cache purge:** With `CF_ZONE_ID` and `CF_API_TOKEN` set, a file that stops being public or is deleted is purged from Cloudflare's cache. The index drops a key's last public reference and the file's deletion (`DELETE /api/upload/:key`, deleting or purging an entry with its files, the retention sweep, dropping a seed) insert the key into `media_purge_pending` in the same D1 transaction. A drain sends the queue to `POST /zones/{zone_id}/purge_cache` as `prefixes` (`<host>/api/media/<key>` for each of `MEDIA_CDN_URL` and `MEDIA_BASE_URL`), at most 30 per request, after every write (`scheduler.waitUntil`) and from the cron job. A prefix purge also matches `?preset=` variants, so the original and every variant go in one entry. A request that fails or is rate limited (HTTP `429` or error `1134`) leaves its keys queued; each failure doubles the wait before the key is tried again, from one minute up to one hour. A key that is public again before it is purged is withdrawn from the queue. Without the two variables the queue still records the keys and the cron empties it without sending anything.

**Client usage (`@beechcms/client`)**

```ts
import { media, mediaSrcSet } from '@beechcms/client'

media(key, { preset: 'card', format: 'webp', baseUrl })
// A granted URL keeps its grant: media(entry.data.cover, { preset: 'card' }) → …?preset=card&exp=…&sig=…

// <img srcset={mediaSrcSet(key, ['w-640', 'w-1280', 'w-1920'], { format: 'webp', baseUrl })} sizes="100vw">
```

---

## Delete — `DELETE /api/upload/:key`

Deletes the object from storage, removes its tracking row from `media_objects`, and decrements `total_storage_bytes` in `system_stats`.

**Access Control:** Requires `media:delete` or `media:delete_any` at `*`. The caller must be the original uploader (`uploaded_by === userId`) or hold `media:delete_any` at the global scope (`*`). Others receive `403 Forbidden`.

**Response `200 OK`**

```json
{ "success": true }
```

This route runs the same deletion path as `POST /api/media-library/files/delete`, but has no confirmation: a file that an entry, an entry template or an avatar still uses is refused with `409 media_file_in_use`. Other refusals: `503 media_usage_unavailable` when usage cannot be read, and `500 media_delete_failed` (with `reason`) when the storage delete failed. It stays for the rich text editor's session cleanup and the script SDK's `media.delete`. Use `POST /api/media-library/files/delete` to delete a file in use deliberately.

---

## Media library — `/api/media-library`

A folder is a database row, never a storage prefix. **Keys, stored objects and public URLs never change**: moving a file, renaming it or renaming a folder touches only `media_objects.folder_id`, `media_objects.display_name` or `media_folders`. Every route needs a global (`*`) grant; a seed-scoped grant confers nothing.

| Route | Permission |
|---|---|
| `GET /api/media-library/files` | `media:read` |
| `POST /api/media-library/files/move` | `media:organize` |
| `PATCH /api/media-library/files/:key` | `media:organize` |
| `GET /api/media-library/folders` | `media:read` |
| `POST /api/media-library/folders` | `media:organize` |
| `PATCH /api/media-library/folders/:folderId` | `media:organize` |
| `DELETE /api/media-library/folders/:folderId` | `media:organize` |

Organizing is not limited to the uploader. The `media:write` OAuth scope covers all four writes.

### Listing files — `GET /api/media-library/files`

| Query | Default | Meaning |
|---|---|---|
| `folder` | `root` | Folder id, `root`, or `all` for every folder at once. Ignored when `q`, `type` or `unused=true` is set: each spans every folder. |
| `q` | none | Case-insensitive match on display name and file name (ASCII), at most 100 characters. `%` and `_` match themselves. |
| `type` | none | `image`, `video`, `audio`, `document` or `other` (archives are `other`). |
| `accept` | none | `image`, `document` or `any`, the accepted kinds of a `file` field. Narrows the listing inside its scope and, unlike `type`, never spans every folder. |
| `maxBytes` | none | Lists only files of at most this many bytes. Never spans every folder. |
| `unused` | `false` | `true` lists only files nothing references, across every folder, and adds the `unused` summary. |
| `sort` | `date` | `date`, `name` or `size`. |
| `order` | `desc` for `date` and `size`, `asc` for `name` | `asc` or `desc`. |
| `limit` | `50` | 1 to 100. |
| `cursor` | none | The `nextCursor` of the previous page. |

With `folder=all` the items of every folder come in one sequence, so `sort=size` lists the largest files of the whole library first.

The response is `{ "items": MediaLibraryFile[], "nextCursor": string | null, "unused": { "files": number, "bytes": number } | null }`. `unused` is the exact count and byte total of every file the filter matches (not just the page), and is `null` without `unused=true`. Ties on the sort value break on the key, so a file uploaded or deleted between two pages never makes another file skip or repeat. The cursor is opaque and bound to its `sort` and `order`: one minted for another pair is refused with `400 media_invalid_request` (`field: "cursor"`).

```json
{
  "key": "1717000000-a1b2c3d4-photo.jpg",
  "url": "https://api.beech.local/api/media/1717000000-a1b2c3d4-photo.jpg",
  "name": "Hero photo",
  "displayName": "Hero photo",
  "filename": "photo.jpg",
  "mimeType": "image/jpeg",
  "type": "image",
  "sizeBytes": 48211,
  "uploadedBy": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "createdAt": 1717000000,
  "folderId": "0f8fad5b-d9cb-469f-a165-70867728950e",
  "folderPath": [{ "id": "0f8fad5b-d9cb-469f-a165-70867728950e", "name": "Brand" }],
  "usageCount": 2
}
```

`name` is `displayName` when set, else `filename`. `folderPath` runs from the root down to the containing folder and is empty at the root. `usageCount` is the number of references to the file, readable or not, from a scan at most 60 seconds old. It is `null` (never `0`) when usage cannot be read, and `unused=true` then answers `503 media_usage_unavailable`: unknown is never unused.

### Looking up files — `POST /api/media-library/files/lookup`

Reads up to 50 files by key in one request. The body is `{ "keys": string[] }`: 1 to 50 distinct keys.

The response is always `200` with `{ "files": MediaLibraryFile[], "missingKeys": string[] }`. `files` holds the tracked files in request order, in the shape of the listing. `missingKeys` holds every requested key with no tracked file, in request order: a file deleted meanwhile, or a key that was never a library file. A request where every key is missing is still `200`.

An empty list, duplicate keys or more than 50 keys answer `400 media_invalid_request`. The route needs `media:read` at the global scope, like the listing, and writes no activity entry.

Unlike `unused=true`, a lookup never answers `503`: when the usage scan fails, the files come back with `usageCount: null`. The dashboard's library picker uses it to check a selection before saving it, so a file deleted while an editor was choosing fails gracefully instead of being written into a field.

### What counts as a reference

A file counts as referenced when any of these holds its key:

- a `file`, rich text, JSON, group or repeater field of an entry, in a live entry, an unpublished draft or a trashed entry, of an active or a soft-deleted seed;
- a confidential field, which is decrypted for the check;
- an entry template, including its sealed values;
- a user's profile picture.

Both the `/api/media/<key>` URL and the CDN URL form match, and a query string such as `?w=320` is ignored. Restricted fields, content revisions and external sites are not checked. If a confidential value cannot be decrypted, the check fails instead of reporting its file as unused. `unused=true` is therefore a list of candidates to review, and nothing is deleted automatically.

Every purge (single, bulk, retention sweep and seed purge) deletes only the files that nothing else references. The check runs after the purge, so the purged entries no longer count; a file shared only among the purged entries is deleted with them.

### Where a file is used — `GET /api/media-library/files/:key/usage`

Requires `media:read`. Returns one report:

```json
{
  "key": "1717000000-a1b2c3d4-photo.jpg",
  "total": 3,
  "hiddenCount": 1,
  "sources": [
    { "kind": "entry", "seedSlug": "posts", "seedLabel": "Posts", "entryId": "…", "title": "Hello", "fields": [{ "alias": "image", "label": "Featured Image" }], "state": "live" },
    { "kind": "entry_template", "seedSlug": "posts", "seedLabel": "Posts", "templateId": "…", "name": "Cover template" },
    { "kind": "avatar", "userId": "…", "name": null }
  ]
}
```

- `state` is `live`, `draft` (only the unpublished draft holds the file) or `trash`.
- Entries and templates in a seed the caller cannot read (`content:read` at that seed) are counted in `hiddenCount` and never named. `total` is `sources.length + hiddenCount`.
- An entry `title` is the display name as the dashboard shows it: `null` when hidden, `••••••••` when masked.
- An avatar line is always listed. The user's `name` is filled only for that user or a holder of `manage_users` at `*`.
- The report may be up to 60 seconds stale. Every delete re-reads usage fresh.
- `404 media_file_not_found` for an untracked key; `503 media_usage_unavailable` when usage cannot be read.

### Deleting files — `POST /api/media-library/files/delete`

Requires `media:delete` or `media:delete_any` at `*`. Body: `{ "keys": string[], "confirmUsage"?: string | null }`, 1–50 distinct keys. Deletion is permanent: there is no trash. Checks run in this order over the whole selection, and a refusal deletes nothing:

1. Every key is tracked, else `404 media_file_not_found` with `keys`.
2. Every file is the caller's own upload, or the caller holds `media:delete_any` at `*`, else `403 media_delete_forbidden` with `keys`.
3. Usage is scanned fresh, else `503 media_usage_unavailable`.
4. A file in use is refused with `409`:

```json
{ "error": "media_file_in_use", "files": [ /* usage reports of the used files */ ], "usageToken": "<64 hex>" }
```

Repeat the request with `"confirmUsage": "<usageToken>"` to delete anyway. The token digests the exact usage of the selection, so any source added or removed since the refusal (or a state change) produces a new `409` with a new token. A selection that is no longer used is deleted whatever the token.

On success the response is `200`:

```json
{ "deleted": ["a.png"], "failed": [{ "key": "b.png", "reason": "storage" }], "totalBytes": 498, "fileCount": 50 }
```

`reason` is `not_tracked`, `lookup` (the row read failed), `storage` (the object delete failed; row and counter unchanged), `cache_purge` (the object is gone but its CDN purge could not be queued; row and counter unchanged, retrying queues it) or `tracking` (the object is gone but the row or counter update failed; retrying converges). Failed files stay listed.

### Renaming and moving files

- `PATCH /api/media-library/files/:key` with `{ "displayName": "New name" }` sets the label (1 to 255 characters). `{ "displayName": null }` resets it to the file name. It answers the updated `MediaLibraryFile`.
- `POST /api/media-library/files/move` with `{ "keys": [...], "folderId": "<id>" | null }` moves up to 50 distinct keys, or to the root with `null`. It is all or nothing and answers `{ "moved": n }`. A move into the current folder answers `200` with `moved: 0`.

### Folders

`GET /api/media-library/folders` answers `{ "folders": MediaFolder[] }`, flat, ordered by name. A `MediaFolder` is `{ id, name, parentId, fileCount, createdAt, updatedAt }`; `fileCount` counts files directly inside, not in subfolders.

- `POST /api/media-library/folders` with `{ "name": "Brand", "parentId": null }` answers `201`.
- `PATCH /api/media-library/folders/:folderId` with `name`, `parentId` or both renames and moves it in one step. An empty body is refused.
- `DELETE /api/media-library/folders/:folderId` answers `204`, and only for an empty folder.

Rules and limits:

- A name is 1 to 80 characters after trimming, with no `/` and no control character.
- Names are unique among siblings, ASCII case-insensitively.
- A folder tree is at most 8 levels deep (a root folder is level 1) and holds at most 1000 folders.
- A folder cannot move into itself or one of its descendants.
- These rules hold under concurrent requests. A file confirmed or moved into a folder wins over the deletion of that folder.

### Errors

The body is `{ "error": "<code>" }` plus the extra fields shown. Messages are not part of the contract.

| Status | `error` | Extra fields | When |
|---|---|---|---|
| `400` | `media_invalid_request` | `field` | Query or body refused, or a cursor that does not decode or belongs to another `sort`/`order`. `field` is the first offending path, `body` for non-JSON. |
| `404` | `media_file_not_found` | `keys` (move and delete) | Rename, usage or delete of an untracked key, or a move naming untracked keys. |
| `403` | `media_delete_forbidden` | `keys` | Delete naming files the caller did not upload, without `media:delete_any` at `*`. |
| `409` | `media_file_in_use` | `files`, `usageToken` | Delete of files still in use without a matching `confirmUsage`. |
| `503` | `media_usage_unavailable` | none | Usage cannot be read, so a delete or `unused=true` is refused. |
| `404` | `media_folder_not_found` | none | Unknown `folder`, move target, `parentId` or `folderId`. |
| `409` | `media_folder_name_taken` | none | A sibling already has that name. |
| `409` | `media_folder_not_empty` | `files`, `folders` | Delete of a folder that still holds something. |
| `409` | `media_folder_limit_reached` | none | 1000 folders already exist. |
| `422` | `media_folder_cycle` | none | Move into itself or a descendant. |
| `422` | `media_folder_too_deep` | none | Create or move beyond 8 levels. |

### Activity

Every successful write logs one entry with entity type `media`:

| Route | `action` | `entityId` | `details` |
|---|---|---|---|
| `PATCH …/files/:key` | `update` | the key | `{ op: "rename", name, previous }` |
| `POST …/files/move` (only when `moved > 0`) | `bulk_update` | the folder id, or `root` | `{ op: "move", count, folderId, name }` |
| `POST …/folders` | `create` | the folder id | `{ op: "folder_create", name, parentId }` |
| `PATCH …/folders/:folderId` | `update` | the folder id | `{ op: "folder_update", name, parentId }` |
| `DELETE …/folders/:folderId` | `delete` | the folder id | `{ op: "folder_delete", name }` |
| `POST …/files/delete` (one file deleted) | `delete` | the key | `{ name, size, type, forced }` |
| `POST …/files/delete` (several deleted) | `purge` | `bulk` | `{ op: "bulk_delete", count, forced }` (`forced` is the number deleted while in use) |

A bulk move or delete is logged once, with its count. Nothing is logged when no file was deleted.

---

## Storage diagnostics — `GET /api/settings/storage`

Requires `view_analytics` at `*`. The route returns the storage used (`totalBytes`), the allowance it is read against (`limitBytes`) and the number of tracked files (`fileCount`). It reads no usage, so it answers even when usage cannot be read.

```json
{
  "totalBytes": 510,
  "limitBytes": 10737418240,
  "fileCount": 51,
  "mediaExposure": { "state": "unknown", "reason": "no-cdn", "probedKey": null, "cause": null, "remediation": null }
}
```

`limitBytes` is not a capacity: R2 has no size cap of its own. It is the monthly free allowance of the Cloudflare plan (10 GB), the one reference the dashboard storage widget, the health check and the Storage settings share. `totalBytes` is the sum of the files the CMS tracks, not a measurement of the bucket.

The media library's storage meter and the Storage settings read this route. To find files nothing uses, list `GET /api/media-library/files?unused=true`.

### `mediaExposure`

Reports whether private files are readable without the Worker deciding who may read them, which is what happens when `MEDIA_CDN_URL` fronts the bucket (or the bucket is public through `r2.dev` or a custom domain). The report is additive and never changes the status of the route.

When `MEDIA_CDN_URL` is set and at least one registered file is private (no public field of a live entry references it), the Worker sends one `HEAD` request to `${MEDIA_CDN_URL}/<key>` for the newest such file. The request carries no signed URL or credentials, follows no redirect and gives up after 3 seconds. `MEDIA_CDN_URL` is operator configuration, never request input.

| `state` | `reason` | Meaning |
|---|---|---|
| `exposed` | `cdn-serves-private-file` | The probe got a `2xx`: the CDN or bucket serves a private file to anyone with the link. `cause` and `remediation` say why and what to change: point the CDN origin at the Worker, close public access on the bucket, purge the CDN cache. |
| `not_exposed` | `private-file-protected` | The probe got `401`, `403`, `404` or `410`. |
| `unknown` | `no-cdn` | `MEDIA_CDN_URL` is not set: nothing to probe. |
| `unknown` | `no-private-file` | Every registered file is public, or none is registered. |
| `unknown` | `invalid-cdn-url` | `MEDIA_CDN_URL` is not an `http(s)` URL without credentials. |
| `unknown` | `probe-inconclusive` | The request failed or timed out, answered with a redirect, `429` or `5xx`, or a web page answered for a file that is not one. |

`probedKey` is the file the probe asked for (`null` when nothing was probed); `cause` and `remediation` are `null` unless the state is `exposed`. The dashboard Storage settings page shows an alert only for `exposed`. A `not_exposed` result covers the one file probed, so it does not prove every file is protected; copies a CDN cached while a file was public are outside the check (see [Who can read a file](../features/media-engine.md#who-can-read-a-file)).

Use `POST /api/content/stats/storage/sync` to recompute the counter from the bucket contents when it has drifted for other reasons.

---

## Environment Variables & Bindings

| Name | Type | Description |
|---|---|---|
| `MEDIA_BUCKET` | Binding | Cloudflare Worker native R2 bucket binding (`env.MEDIA_BUCKET`) |
| `R2_ACCESS_KEY_ID` | Secret | S3-compatible API token access key (for SigV4 presigning) |
| `R2_SECRET_ACCESS_KEY` | Secret | S3-compatible API token secret key |
| `R2_ENDPOINT` | Var | S3 endpoint URL (`https://<account_id>.r2.cloudflarestorage.com` or local MinIO) |
| `R2_BUCKET_NAME` | Var | Target bucket name |
| `MEDIA_CDN_URL` | Var (Optional) | Origin of a CDN whose upstream is this Worker. Media URLs become `${MEDIA_CDN_URL}/api/media/<key>`. Never point it at the bucket |
| `MEDIA_BASE_URL` | Var (Optional) | Custom base URL for media endpoints |
| `CF_ZONE_ID` | Var (Optional) | Cloudflare zone of the media hostnames (`MEDIA_CDN_URL` / `MEDIA_BASE_URL`). With `CF_API_TOKEN`, enables the automatic CDN cache purge |
| `CF_API_TOKEN` | Secret (Optional) | Cloudflare API token with only the Cache Purge permission on `CF_ZONE_ID` |
| `MAX_UPLOAD_BYTES` | Var (Optional) | Max upload limit in bytes (default 50 MB, hard cap 500 MB) |
| `IMAGES` | Binding (Optional) | Cloudflare Images binding; enables preset transformations on `GET /api/media/:key` |
| `MEDIA_PRESETS` | Var (Optional) | JSON preset catalog merged by name over the defaults; `null` removes a preset |
| `MEDIA_MAX_DIMENSION` | Var (Optional) | Ceiling in px on a derived variant's side (default 5120, hard cap 8192) |

---

## Storage Abstraction

BeechCMS uses a vendor-agnostic storage layer (`BeechBucket`, `@beechcms/core`):

- **`S3Bucket`**: S3-compatible HTTP client (`@aws-sdk/client-s3`). Generates presigned URLs for client-side uploads both in production (Cloudflare R2 with API token) and in local development (MinIO).
- **`R2BucketAdapter`**: Wrapper over Cloudflare's native `R2Bucket` binding. Optimized for in-worker streaming and deletions.
- **`NullBucket`**: Fail-safe fallback that returns HTTP 503 (`storage_not_configured`) with setup instructions when storage credentials are not provided.
