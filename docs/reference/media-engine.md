---
title: Media API
description: Routes that upload, serve, transform, organize and delete media files.
type: reference
---

# Media API

Files are stored in R2 or another S3-compatible store. The client normally uploads straight to storage with a presigned URL.

Routes under `/api/upload` and `/api/media-library` need `Authorization: Bearer <access_token>` and a [permission](/manage/roles-permissions) on `*`. Permissions on a single Seed give nothing here. Errors are `{ "error": "..." }`. The variables named on this page are in [Configuration](/reference/configuration).

## Upload

1. `POST /api/upload/presign` returns an upload URL.
2. `PUT` the file to that URL.
3. `POST /api/upload/confirm` registers the file.

### Presign

`POST /api/upload/presign`

Permission: `media:upload`.

```json
{ "filename": "photo.jpg", "mimeType": "image/jpeg", "sizeBytes": 204800 }
```

With `"purpose": "import"`, the key is an [import file](/reference/import-export-api#import) rather than a media file.

```json
{ "uploadUrl": "https://...", "key": "1717000000-a1b2c3d4-photo.jpg", "expiresIn": 900 }
```

| Status | `error` | When |
| --- | --- | --- |
| `400` | `filename is required`, `mimeType is required`, `sizeBytes must be a positive number` | Missing field |
| `400` | `Invalid purpose`, `Invalid JSON body` | Bad value or body |
| `400` | `File too large. Max <N> bytes` | Over `MAX_UPLOAD_BYTES`: 50 MiB by default, 500 MiB at most |
| `400` | `File type not allowed` | MIME type not accepted |
| `501` | `presigned_urls_require_s3_credentials` | The R2 binding is used without S3 credentials |
| `503` | `storage_not_configured` | No storage is configured |

### Confirm

`POST /api/upload/confirm`

Permission: `media:upload`. Checks the stored object and registers it. Confirming the same key again answers `200` and changes nothing.

```json
{ "key": "1717000000-a1b2c3d4-photo.jpg", "folderId": null }
```

`folderId` files the upload in a folder. Response `200`: `{ "url": "..." }`. The URL carries a read grant, because a new file is private. Save it as returned: the API stores it without the grant.

| Status | `error` | When |
| --- | --- | --- |
| `400` | `key is required`, `Invalid key format` | Bad key |
| `400` | `File too large. Max <N> bytes`, `File type not allowed` | The stored object is refused |
| `400` | `File content does not match its declared type` | The bytes do not match. The object is deleted |
| `404` | `Object not found in storage` | Nothing was uploaded |
| `404` | `media_folder_not_found` | Unknown folder. The object stays, so you can confirm again |

### Direct upload

`POST /api/upload`

Permission: `media:upload`. Takes `multipart/form-data` with a `file` part and answers `200 { "url", "key" }`. It is for local development: with `ENV=production` it answers `501 presigned_urls_required`. There is no automatic fallback to it.

## Download URL

`GET /api/upload/download-url/:key`

Permission: `media:read`. Returns `{ "downloadUrl": "...", "expiresIn": 900 }` for any registered file. Errors: `404 Media not found` or `Object not found`.

## Media serving (`GET /api/media/:key`) {#media-serving-get-apimediakey}

No authentication. Access follows the content that references the file, see [Who can read a file](/features/media-engine#who-can-read-a-file).

| File | Request | Response |
| --- | --- | --- |
| Public: a public field of a published entry references it | Any | `200`, `Cache-Control: public, max-age=31536000, immutable` |
| Private | Valid `kid`, `exp` and `sig` | `200`, `Cache-Control: private, max-age=<seconds left>` |
| Private | No grant, or an invalid or expired one | `404`, `Cache-Control: no-store` |
| Not registered | Any | `404` |

The authenticated API adds grants to the media URLs it returns. A grant lasts 15 to 30 minutes, or 24 hours in a webhook or an automation email, and is signed with the keys of `MEDIA_SIGNING_KEYS`, see [Rotating the signing keys](/features/media-engine#rotating-the-signing-keys).

Files of active types, such as SVG, HTML, XML and JavaScript, are sent as `application/octet-stream` attachments with a sandboxing `Content-Security-Policy`.

With `MEDIA_CDN_URL`, media URLs take the form `<MEDIA_CDN_URL>/api/media/<key>`. The CDN's origin must be the Worker, forwarding the path and query unchanged. A CDN in front of the bucket serves private files without the check.

With `CF_ZONE_ID` and `CF_API_TOKEN`, a file that is deleted or stops being public is queued for a Cloudflare cache purge. The purge is retried until it succeeds.

### Image transforms

| Parameter | Values | Default |
| --- | --- | --- |
| `preset` | A preset name. Required for a transform | |
| `format` | `original`, `webp`, `jpeg` | `original` |
| `quality` | `low` (60), `medium` (82), `high` (92) | `medium` |

`w`, `h`, `width`, `height`, `fit` and `q` are refused: only named presets exist.

| Preset | Result |
| --- | --- |
| `thumbnail` | Crop 200×200 |
| `avatar` | Crop 128×128 |
| `card` | Crop 400×300 |
| `og-image` | Crop 1200×630 |
| `hero` | Crop 1920×800 |
| `w-320`, `w-480`, `w-640`, `w-768`, `w-1024`, `w-1280`, `w-1536`, `w-1920`, `w-2560`, `w-3840`, `w-5120` | Scaled down to that width, never up |

`MEDIA_PRESETS` changes the catalog. Add a new name rather than redefining one: browsers keep the old variant of a public file.

A variant has a strong `ETag`, and a matching `If-None-Match` answers `304`. Variants of public files are cached at the edge, and variants of private files are not. Without the `IMAGES` binding, the original is returned with `X-Beech-Media-Transform: passthrough-unsupported` and `Cache-Control: no-store`.

| Status | `error` | When |
| --- | --- | --- |
| `400` | `media_param_forbidden`, `media_param_duplicated` | Refused or repeated parameter |
| `400` | `media_preset_required` | `format` or `quality` without `preset` |
| `400` | `media_preset_unknown`, `media_format_invalid`, `media_quality_invalid` | Unknown value |
| `400` | `media_not_transformable` | Not a JPEG, PNG, GIF or WebP |
| `400` | `media_dimension_exceeded` | Larger than `MEDIA_MAX_DIMENSION` |
| `500` | `media_preset_catalog_invalid` | `MEDIA_PRESETS` is malformed |
| `502` | `media_transform_failed` | The Images binding failed |

The [client SDK](/reference/client-sdk) builds these URLs with `media()` and `mediaSrcSet()`.

## Delete one file

`DELETE /api/upload/:key`

Permission: `media:delete` for your own uploads, `media:delete_any` for any file. Response `200`: `{ "success": true }`.

A file in use is refused with `409 media_file_in_use`, with no way to confirm: use [Delete files](#delete-files). Other errors: `403`, `404`, `503 media_usage_unavailable` and `500 media_delete_failed`, which carries `reason`.

## Media library

Folders are database records. Moving or renaming never changes a key or a URL.

| Route | Permission |
| --- | --- |
| `GET /api/media-library/files` | `media:read` |
| `POST /api/media-library/files/lookup` | `media:read` |
| `GET /api/media-library/files/:key/usage` | `media:read` |
| `POST /api/media-library/files/move` | `media:organize` |
| `PATCH /api/media-library/files/:key` | `media:organize` |
| `POST /api/media-library/files/delete` | `media:delete` or `media:delete_any` |
| `GET /api/media-library/folders` | `media:read` |
| `POST`, `PATCH`, `DELETE /api/media-library/folders` | `media:organize` |

### List files

`GET /api/media-library/files`

| Parameter | Default | Description |
| --- | --- | --- |
| `folder` | `root` | Folder id, `root` or `all`. Ignored with `q`, `type` or `unused=true`, which search every folder |
| `q` | | Match on display name and file name, at most 100 characters |
| `type` | | `image`, `video`, `audio`, `document` or `other` |
| `accept` | | `image`, `document` or `any`: what a `file` field accepts |
| `maxBytes` | | Largest file size to list |
| `unused` | `false` | Only files nothing references |
| `sort` | `date` | `date`, `name` or `size` |
| `order` | `desc`, or `asc` for `name` | `asc` or `desc` |
| `limit` | `50` | 1 to 100 |
| `cursor` | | `nextCursor` of the previous page, with the same `sort` and `order` |

Response: `{ "items": [], "nextCursor": null, "unused": null }`. With `unused=true`, `unused` is `{ "files", "bytes" }` for all matches. An item:

```json
{
  "key": "1717000000-a1b2c3d4-photo.jpg",
  "url": "https://...",
  "name": "Hero photo",
  "displayName": "Hero photo",
  "filename": "photo.jpg",
  "mimeType": "image/jpeg",
  "type": "image",
  "sizeBytes": 48211,
  "uploadedBy": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "createdAt": 1717000000,
  "folderId": null,
  "folderPath": [],
  "usageCount": 2
}
```

`usageCount` can be 60 seconds old, and is `null` when usage cannot be read.

### Look up files

`POST /api/media-library/files/lookup`

Body: `{ "keys": [...] }`, 1 to 50 distinct keys. Response `200`: `{ "files": [], "missingKeys": [] }`, in request order.

### File usage

`GET /api/media-library/files/:key/usage`

```json
{
  "key": "1717000000-a1b2c3d4-photo.jpg",
  "total": 3,
  "hiddenCount": 1,
  "sources": [
    { "kind": "entry", "seedSlug": "posts", "seedLabel": "Posts", "entryId": "...", "title": "Hello", "fields": [{ "alias": "image", "label": "Featured image" }], "state": "live" },
    { "kind": "avatar", "userId": "...", "name": null }
  ]
}
```

`kind` is `entry`, `entry_template` (with `templateId` and `name`) or `avatar`. `state` is `live`, `draft` or `trash`. Sources in Seeds you cannot read are only counted, in `hiddenCount`.

A file is in use when a `file`, rich text, JSON, group or repeater field of a live, draft or trashed entry holds it, or an entry template or a profile picture does. Restricted fields, content revisions and external sites are not checked. Entry and Seed purges delete only files that nothing else references.

### Delete files

`POST /api/media-library/files/delete`

```json
{ "keys": ["1717000000-a1b2c3d4-photo.jpg"], "confirmUsage": null }
```

1 to 50 keys. Deletion is permanent. If a file is in use, nothing is deleted:

```json
{ "error": "media_file_in_use", "files": [], "usageToken": "<64 hex characters>" }
```

`files` holds the usage reports. Send the request again with `confirmUsage` set to `usageToken` to delete anyway. If usage changed in between, you get a new token.

Response `200`:

```json
{ "deleted": ["a.png"], "failed": [{ "key": "b.png", "reason": "storage" }], "totalBytes": 498, "fileCount": 50 }
```

`reason` is `not_tracked`, `lookup`, `storage`, `cache_purge` or `tracking`.

### Rename and move

`PATCH /api/media-library/files/:key` takes `{ "displayName": "New name" }`, 1 to 255 characters, or `null` to use the file name. It returns the file.

`POST /api/media-library/files/move` takes `{ "keys": [...], "folderId": "..." }`, up to 50 keys, `null` for the root. It moves all or none and returns `{ "moved": n }`.

### Folders

`GET /api/media-library/folders` returns `{ "folders": [{ "id", "name", "parentId", "fileCount", "createdAt", "updatedAt" }] }`. `fileCount` excludes subfolders.

`POST /api/media-library/folders` takes `{ "name": "Brand", "parentId": null }` and answers `201`. `PATCH /api/media-library/folders/:folderId` takes `name`, `parentId` or both. `DELETE` answers `204` for an empty folder.

A name has 1 to 80 characters without `/`, unique among siblings regardless of case. Folders nest 8 levels deep, up to 1000 folders.

### Library errors

| Status | `error` | When |
| --- | --- | --- |
| `400` | `media_invalid_request` (`field`) | Bad query, body or cursor |
| `403` | `media_delete_forbidden` (`keys`) | Deleting others' files without `media:delete_any` |
| `404` | `media_file_not_found`, `media_folder_not_found` | Unknown file or folder |
| `409` | `media_file_in_use` | See [Delete files](#delete-files) |
| `409` | `media_folder_name_taken`, `media_folder_limit_reached` | Folder rules |
| `409` | `media_folder_not_empty` (`files`, `folders`) | Deleting a folder with content |
| `422` | `media_folder_cycle`, `media_folder_too_deep` | Invalid move |
| `503` | `media_usage_unavailable` | Usage cannot be read, so delete and `unused=true` are refused |

## Storage figures

[`GET /api/settings/storage`](/reference/account-api#storage) returns `totalBytes`, the sum of tracked files, `limitBytes`, the R2 free allowance of 10 GB rather than a capacity, `fileCount` and `mediaExposure`.

`mediaExposure` is `{ state, reason, probedKey, cause, remediation }`. When `MEDIA_CDN_URL` is set, the Worker requests one private file through it.

| `state` | `reason` | Meaning |
| --- | --- | --- |
| `exposed` | `cdn-serves-private-file` | The CDN serves private files. `cause` and `remediation` say what to change |
| `not_exposed` | `private-file-protected` | The probed file was refused |
| `unknown` | `no-cdn`, `no-private-file`, `invalid-cdn-url`, `probe-inconclusive` | Nothing could be concluded |

[`POST /api/content/stats/storage/sync`](/reference/views-and-notifications-api#stats) recounts the storage total from the bucket.
