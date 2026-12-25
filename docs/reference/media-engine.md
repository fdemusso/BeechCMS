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

{ "key": "1717000000-a1b2c3d4-photo.jpg" }
```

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

---

## Download URL — `GET /api/upload/download-url/:key`

Generates a presigned read URL with a 900-second TTL for private assets.

**Access Control:** Requires `content:read` at `*`. The caller must be the original uploader (`media.uploaded_by === userId`) or hold `manage_users` at the global scope (`*`). Others receive `403 Forbidden`.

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

**Access Control:** Requires `content:delete` at `*`. The caller must be the original uploader (`uploaded_by === userId`) or hold `manage_users` at the global scope (`*`). Others receive `403 Forbidden`.

**Response `200 OK`**

```json
{ "success": true }
```

---

## Storage diagnostics — `GET /api/settings/storage`

The authenticated settings route returns storage usage (`totalBytes`, `fileCount`), the allowance it is read against (`limitBytes`) and a page of tracked media files that are not referenced by content, entry templates or a user avatar. Supply `offset` (default `0`) and `limit` (default `50`, maximum `50`) to browse orphan files. Both parameters must be non-negative safe integers, and `limit` must be at least `1`; invalid values return `400 settings-storage-invalid-pagination`.

```json
{
  "totalBytes": 510,
  "limitBytes": 10737418240,
  "fileCount": 51,
  "orphans": [{ "key": "media/example.png", "filename": "example.png", "mime_type": "image/png", "size_bytes": 10, "uploaded_by": "user-id", "created_at": 1700000000 }],
  "orphanTotal": 51,
  "orphanBytes": 510,
  "orphanOffset": 0,
  "orphanLimit": 50,
  "mediaExposure": { "state": "unknown", "reason": "no-cdn", "probedKey": null, "cause": null, "remediation": null }
}
```

`limitBytes` is not a capacity: R2 has no size cap of its own. It is the monthly free allowance of the Cloudflare plan (10 GB), the one reference the dashboard storage widget, the health check and the Storage settings share. `totalBytes` is the sum of the files the CMS tracks, not a measurement of the bucket. `orphanTotal` and `orphanBytes` cover the full tracked media library, while `orphans` contains only the requested page. Request the next page with `offset + orphanLimit` while that value is less than `orphanTotal`. The route scans tracked media to compute exact totals on each request; its response size remains bounded by `limit`.

A file counts as referenced when a `file` field of any registered seed points to it, in a live entry or in an unpublished draft. References outside `file` fields (for example rich text embeds or external sites) are not detected. The report is therefore a list of candidates to review, and nothing is deleted automatically.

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

## Reviewed orphan cleanup — `POST /api/settings/storage/orphans/delete`

Deletes orphans selected from the storage report. Requires `content:delete` at global scope. A caller without `manage_users` at `*` may delete only their own uploads, which is the same rule as `DELETE /api/upload/:key`.

```json
{ "keys": ["media/example.png"] }
```

`keys` must contain 1–50 distinct, non-empty strings, otherwise the response is `400 settings-storage-invalid-orphan-keys`. Every key is checked again before anything is deleted. If any check fails, nothing is deleted and the response lists the offending `keys`:

| Status | `type` | Cause |
|---|---|---|
| 404 | `settings-storage-orphan-not-found` | The key is not tracked media. |
| 403 | `settings-storage-orphan-forbidden` | The caller did not upload the file and does not hold `manage_users` at `*`. |
| 409 | `settings-storage-orphan-referenced` | A live or draft content field, an entry template or an active avatar references the key. |

On success, each object is removed from the bucket and from `media_objects`. The storage counter is reduced by each file's tracked size, and the response returns the updated `totalBytes` and `fileCount`:

```json
{ "deleted": ["media/example.png"], "totalBytes": 498, "fileCount": 50 }
```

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
