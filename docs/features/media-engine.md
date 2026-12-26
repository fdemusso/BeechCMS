---
title: Direct-to-R2 Media Engine
description: Zero-memory edge storage architecture for Cloudflare R2 and S3-compatible buckets in BeechCMS.
---

# Direct-to-R2 Media Engine

Traditional CMS architectures funnel file uploads through the application server, buffering megabytes of binary data into server memory. On serverless edge runtimes (such as Cloudflare Workers with strict 128 MB RAM ceilings), streaming heavy media files quickly leads to CPU exhaustion and Out-Of-Memory crashes.

BeechCMS solves this with an edge-native **Direct-to-R2 Media Engine**:
1. The Edge Worker serves solely as an authorization, MIME validation, and key negotiation gatekeeper.
2. The client uploads the binary payload **directly to Cloudflare R2 / S3 storage** via AWS Signature V4 presigned URLs.
3. Zero upload bytes touch Worker memory.

<p align="center">
  <img src="/images/media-engine-pipeline.svg" alt="BeechCMS Direct-to-R2 Zero-Memory Upload Pipeline" style="width: 100%; max-width: 860px; margin: 16px 0;" />
</p>

---

## Core Capabilities

- **Zero Worker Memory Footprint**: Large images, PDFs, and assets bypass Worker RAM completely.
- **Strict Edge Validation**: Filename sanitization, MIME-type whitelisting, and file-size ceilings (50 MB default, up to 500 MB max) are enforced prior to issuing the presigned URL.
- **Collision-Resistant Keys**: Files are keyed with `${timestamp}-${randomSuffix}-${cleanFilename}`, preventing accidental overwrites.
- **Development-Only Fallback Route**: For local development without S3 SigV4 credentials, BeechCMS provides a fallback (`POST /api/upload`, `multipart/form-data`) that proxies the file through the Worker into the storage bucket. When `ENV` is `production` the route is disabled and answers `501 { "error": "presigned_urls_required" }` before reading the body, so production deployments must configure S3 credentials and use the presigned flow.
- **Access Inherited From Content**: A file is public only while a public field of a published entry references it. Every other file is private and opens only through a short-lived signed URL that the authenticated API hands out (see [Who can read a file](#who-can-read-a-file)).
- **Edge Media Serving & Stored-XSS Protection**: Files are served via `GET /api/media/:key` with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`; public files also carry `Cache-Control: public, max-age=31536000, immutable`. Active MIME types (SVG, HTML, XML) are forced to download as attachments.
- **Edge-Native Preset Transformations**: Transform raster assets on-the-fly through Cloudflare Images bindings using bounded presets (crop and scale). Protected against DoS via pre-registered catalog constraints and cached immutably at the edge with strong ETags.
- **Private Asset Downloads**: Private/authenticated downloads with ownership and role-based access control are issued as temporary presigned URLs via `GET /api/upload/download-url/:key`.
- **Visual Media Gallery & Editors**: Embedded in the Dashboard via the `MediaGalleryWidget` (with thumbnail overview and automated cross-seed orphan cleanup), schema-driven `file` field editors (`MediaEdit`), and TipTap Rich Text with session-based orphan pruning.

---

## Upload Flow: Step-by-Step

### 1. Request Presigned URL

The client asks BeechCMS for permission to upload:

```typescript
const response = await fetch('/api/upload/presign', {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    filename: 'hero-banner.webp',
    mimeType: 'image/webp',
    sizeBytes: 1048576 // 1MB
  })
})

const { uploadUrl, key, expiresIn } = await response.json()
```

### 2. Stream Direct to Storage

The client issues a standard `PUT` request with the binary payload directly against Cloudflare R2:

```typescript
await fetch(uploadUrl, {
  method: 'PUT',
  headers: {
    'Content-Type': 'image/webp'
  },
  body: fileBlob
})
```

### 3. Confirm and Index

Once R2 returns `200 OK`, the client finalizes the upload:

```typescript
const confirmResponse = await fetch('/api/upload/confirm', {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ key })
})

const { url } = await confirmResponse.json()
```

---

## Who can read a file

A file has no permissions of its own: it inherits them from the content that references it.

- **Public**: a public field of a published, not trashed entry in a seed with `allowPublicRead` references the file. "Public field" means exactly what the Public API returns to an anonymous caller: not `internal`, `confidential` or `restricted`, not `public: false`, not hidden or masked. With `PUBLIC_PUBLISHED_ONLY` on (the default) only `status = 'published'` entries count, so a draft never publishes its files before itself.
- **Private**: every other file, including one that was uploaded but is not used yet, one used only in a draft, a template, a profile picture, or a field the public cannot read.

`GET /api/media/:key` serves a public file to anyone, with long-lived public caching. A private file answers `404`, exactly like a missing one, unless the URL carries a valid grant: the `kid`, `exp` and `sig` query parameters. The authenticated API (dashboard, API tokens, OAuth clients, MCP) adds a grant to every media URL in its JSON responses, so a caller that may read an entry gets working links to its files and nobody else does.

| | Public file | Private file |
|---|---|---|
| Without a grant | `200`, `Cache-Control: public, max-age=31536000, immutable` | `404`, `Cache-Control: no-store` |
| With a valid grant | `200` (served as public) | `200`, `Cache-Control: private, max-age=<seconds left>` |
| Edge cache of preset variants | Shared | Never used |

**Grants expire.** A grant in an API response is valid for 15 to 30 minutes (a grant in a webhook or an email lasts 24 hours, see below). Grants minted in the same 15-minute window are identical, so the browser cache keeps working across page loads. A user whose role is removed or whose account is deactivated loses access to private files once the grants they already hold expire. Grants are HMAC signatures made with a dedicated signing key, independent of `JWT_SECRET` sessions once you set `MEDIA_SIGNING_KEYS` (see [Rotating the signing keys](#rotating-the-signing-keys)).

**Grants are never stored.** The API strips `kid`, `exp` and `sig` from media URLs in every JSON body it receives, so an entry read from the API and saved back stores the bare URL. Exports (downloads) keep bare URLs too.

### Rotating the signing keys

Every grant names the key that signed it (`kid`) and the signature covers that name, so several keys can be valid at once, the way CloudFront key groups and Cloud CDN signing keys work. `MEDIA_SIGNING_KEYS` is an ordered, comma-separated list of `id:secret` entries, at most 3. The first key signs new grants and every key in the list verifies. An id is 1 to 32 letters, digits, `-` or `_`; a secret is at least 16 characters (use 32 random bytes, for example `openssl rand -hex 32`). An invalid list is refused with an error rather than ignored.

```bash
npx wrangler secret put MEDIA_SIGNING_KEYS --env production
# 2026b:<new secret>,2026a:<current secret>
```

Without `MEDIA_SIGNING_KEYS` there is one key, `default`, derived from `JWT_SECRET`: no configuration is needed, but rotating `JWT_SECRET` then signs every user out too.

**Planned rotation** (no URL in use breaks):

1. Put the new key first and keep the old one: `new:<secret>,old:<secret>`. New grants are signed with `new`; grants already handed out keep working.
2. Wait one maximum grant lifetime: 24 hours (a grant in a webhook or an email) plus one 15-minute signing window.
3. Remove the old key: `new:<secret>`. Grants signed with `old` answer `404` from now on.

**Emergency revocation** (a leaked grant, an offboarded user's cached URLs): remove the compromised key from the list, with a new key first if the list would otherwise be empty. Every grant it signed stops working on the next request after the deploy, and nobody is signed out because sessions do not use these keys. Switching from the implicit `default` key to a list drops the `default` key, so it revokes the grants it signed in the same way.

A grant with an unknown or removed `kid` is refused exactly like any invalid grant (`404`).

**Visibility follows the content.** Writing an entry, trashing it, publishing or unpublishing it, or changing which fields of a seed are public updates the visibility of the affected files. The change is applied right after the write, and a cron job catches up with anything left (a large import, a schema change on a big seed). A file that loses its last public reference becomes private at once; a field that stops being public makes its files private in the same request that changes the schema.

**The CDN cache is purged automatically.** A public file is cached for up to a year (`max-age=31536000`), so when a file stops being public (its entry is unpublished or trashed, or its field stops being public) or is deleted, BeechCMS asks the CDN to drop it. The request is queued in the same database transaction as the change, sent right after the write, and retried by the cron job when the CDN refuses it or is rate limited, so a failed purge is never lost. A file that another published entry still references is not purged.

Set `CF_ZONE_ID` and `CF_API_TOKEN` to turn it on (without them nothing is sent):

- `CF_ZONE_ID` is the Cloudflare zone that serves the media hostnames: the hosts of `MEDIA_CDN_URL` and `MEDIA_BASE_URL`. At least one of the two must be set, because a background purge has no request to learn the host from, and both must belong to that zone.
- `CF_API_TOKEN` is an API token with only the **Zone > Cache Purge > Purge** permission on that zone. It is a secret: `wrangler secret put CF_API_TOKEN`.
- What is purged is every URL under `<host>/api/media/<key>`: the file itself and all its `?preset=` variants, in one request, on every Cloudflare plan (purge by prefix). Requests carry at most 30 prefixes. Cloudflare limits purge requests by plan (the Free plan allows 5 requests per minute); when it answers with a rate limit (error `1134`) the files stay queued and are sent again on the next cron tick, with a growing delay.
- Not covered: copies in browsers (they expire by themselves, up to a year after the visit), CDNs other than Cloudflare (AWS CloudFront and others have no implementation: the purger is an interface, `IMediaCachePurger`), and a CDN zone that is not the one named by `CF_ZONE_ID`. Files that stopped being public before `CF_ZONE_ID` was set are not purged either: purge them by hand once (step 5 of [Sweeping files with no record](#sweeping-files-with-no-record)).

> [!WARNING]
> **A CDN must sit in front of the Worker, never in front of the bucket.** With `MEDIA_CDN_URL` set, the API hands out `${MEDIA_CDN_URL}/api/media/<key>` and the CDN's origin has to be this Worker, so every request still passes the access rules above: a public file is cached by the CDN (`public, immutable`), a private file answers `404` without a grant and is `private`, which a shared cache never stores. A CDN whose origin is the bucket serves private files to anyone who has the link, and BeechCMS cannot prevent it: that setup is unsupported.
>
> BeechCMS checks for it. When `MEDIA_CDN_URL` is set and at least one registered file is private, `GET /api/settings/storage` requests that file's bucket-direct URL (`${MEDIA_CDN_URL}/<key>`, no signed URL) and reports the result as `mediaExposure`. A `200` means the CDN or the bucket serves private files: the Storage settings page shows an alert with the cause and the fix (point the CDN origin at the Worker, close public access on the bucket, purge the CDN cache). See [Storage diagnostics](../reference/media-engine.md#storage-diagnostics--get-apisettingsstorage).

> [!NOTE]
> Webhook payloads and automation emails leave the API and cannot be refreshed, so BeechCMS adds a grant to every media URL of this Worker in them when it delivers them. The grant lives 24 to 24 hours 15 minutes, which is the longest a grant can live: the media route refuses a grant that expires later. Stored content keeps bare URLs, and a webhook signature covers the body with the grants already in it. After the grant expires, fetch the entry through the authenticated API to get a fresh URL.

---

## Media Asset Serving

BeechCMS delivers assets through the edge Worker with caching and security headers. A public file:

```http
GET /api/media/1717000000-a1b2c3d4-hero-banner.webp
```

Response:
```http
HTTP/1.1 200 OK
Content-Type: image/webp
Cache-Control: public, max-age=31536000, immutable
X-Content-Type-Options: nosniff
Content-Security-Policy: default-src 'none'; sandbox
```

> [!NOTE]
> **Stored-XSS Prevention**: Active content MIME types (`image/svg`, `text/`, `application/xml`, `application/xhtml`, `application/javascript`) are forced to download with `Content-Type: application/octet-stream` and `Content-Disposition: attachment; filename="<original-filename>"`.
> When `MEDIA_CDN_URL` is set, media links use the CDN domain (`${MEDIA_CDN_URL}/api/media/<key>`), and the CDN fetches them from this Worker, so the access rules above apply unchanged.

### Edge Preset Transformations

BeechCMS supports edge-native image transformations directly on the public media route using the Cloudflare Images binding:

```http
GET /api/media/1717000000-a1b2c3d4-hero-banner.webp?preset=card&format=webp&quality=high
```

- **Preset-Only Security**: Free-form dimension parameters (`w`, `h`, `fit`, `q`) are rejected (`400 media_param_forbidden`) to avoid cache-busting and resource-exhaustion attacks.
- **Edge Cache API**: Variants are cached at Cloudflare edge colos (`caches.default`) with strong ETags and revalidated against storage metadata.
- **Private files**: a variant of a private file needs a grant like the original, is served with `Cache-Control: private` and is never written to the shared edge cache.
- **Client SDK Integration**: Use `media()` and `mediaSrcSet()` from `@beechcms/client` to construct canonical URLs and responsive `srcset` markup. Both keep the grant (`exp`, `sig`) of the URL they start from.

> [!TIP]
> For complete details on the preset catalog, query parameters, error responses, and configuration variables (`IMAGES`, `MEDIA_PRESETS`, `MEDIA_MAX_DIMENSION`), see the [Media Engine Reference](/reference/media-engine#media-serving-get-apimediakey).

---

## Storage Configuration

In your Cloudflare `wrangler.jsonc` (or `wrangler.toml`), bind the native R2 bucket:

```jsonc
{
  "r2_buckets": [
    {
      "binding": "MEDIA_BUCKET",
      "bucket_name": "beech-media-production"
    }
  ]
}
```

For presigned URL generation (client-direct uploads), provide S3-compatible API credentials in environment variables:

```bash
# Cloudflare R2 S3-Compatible API Credentials
R2_ACCESS_KEY_ID="<your-r2-access-key-id>"
R2_SECRET_ACCESS_KEY="<your-r2-secret-access-key>"
R2_ENDPOINT="https://<account-id>.r2.cloudflarestorage.com"
R2_BUCKET_NAME="beech-media-production"

# Optional settings
# MEDIA_CDN_URL="https://cdn.example.com"
# MAX_UPLOAD_BYTES="52428800" # 50 MB (hard cap: 500 MB)
```

> [!TIP]
> Locally you need no credentials: with the `MEDIA_BUCKET` binding alone (Wrangler emulates R2) the dashboard falls back to native Worker streaming via `POST /api/upload`. That route is closed when `ENV` is `production`, where S3 credentials are required. If no storage is configured at all, `NullBucket` safely throws `503 Service Unavailable` with setup instructions.

### Sweeping files with no record

`media_objects` is the list of files BeechCMS serves. A bucket object with no row there answers `404` and does not appear in the Media library, but its bytes stay in storage. They come from uploads that were never confirmed and from releases before 0.9.9, which kept files refused at confirm. Nothing deletes them automatically, so run this sweep once after upgrading from an older release, and again whenever you want to reclaim the space.

You need [Wrangler](https://developers.cloudflare.com/workers/wrangler/), the [AWS CLI](https://developers.cloudflare.com/r2/examples/aws/aws-cli/), `jq`, and an R2 API token with **Object Read & Write** on the media bucket. Run every step in one Bash shell, from the folder of your `wrangler.jsonc`.

> [!WARNING]
> R2 keeps no previous versions: a deleted object is gone. Use the bucket and the database of the **same** environment, and do not run this on a bucket that other applications or environments write to, because their files have no row here and would be listed as leftovers.

**1. Set up.**

```bash
export AWS_ACCESS_KEY_ID="<r2-access-key-id>" AWS_SECRET_ACCESS_KEY="<r2-secret-access-key>" AWS_DEFAULT_REGION=auto
ENDPOINT="https://<account-id>.r2.cloudflarestorage.com"
BUCKET="beech-media-production"
SWEEP="$HOME/beech-media-sweep" && mkdir -p "$SWEEP/backup"
d1() { npx wrangler d1 execute DB --remote --json --command "$1"; }   # add --env <name> if you deploy with one
```

**2. List the bucket, then the registered files.** Keep this order: a file confirmed in between is then never taken for a leftover. The first command skips objects of the last 7 days, whose upload may still be in progress, and the reserved `_deletion-ledger/` prefix, which is your [evidence of erasure](/features/trash) and must never be deleted. The second also keeps the files of imports that have not finished.

```bash
aws s3api list-objects-v2 --endpoint-url "$ENDPOINT" --bucket "$BUCKET" --output json \
  | jq -r '(now - 7 * 86400) as $cutoff | .Contents[]?
      | select((.LastModified[0:19] + "Z" | fromdateiso8601) < $cutoff)
      | .Key | select(startswith("_deletion-ledger/") | not)' \
  | LC_ALL=C sort > "$SWEEP/bucket.txt"

d1 "SELECT key FROM media_objects UNION SELECT object_key FROM content_import_jobs WHERE finished_at IS NULL" \
  | jq -r '.[0].results[].key' | LC_ALL=C sort > "$SWEEP/registered.txt"

LC_ALL=C comm -23 "$SWEEP/bucket.txt" "$SWEEP/registered.txt" > "$SWEEP/orphans.txt"
wc -l "$SWEEP"/*.txt
```

**Stop if `registered.txt` is empty or much shorter than your Media library**: the query failed or read another database, and `orphans.txt` would list files in use.

**3. Look for leftovers that content still names.** Their links have been broken since the file stopped being served.

```bash
d1 "SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'content\_%' ESCAPE '\' OR name = 'entry_templates') AND name <> 'content_import_jobs'" \
  | jq -r '.[0].results[].name' \
  | while read -r table; do d1 "SELECT * FROM \"$table\"" < /dev/null; done > "$SWEEP/content.json"
d1 "SELECT avatar_url FROM users WHERE avatar_url IS NOT NULL" >> "$SWEEP/content.json"

grep -oFf "$SWEEP/orphans.txt" "$SWEEP/content.json" | sort -u
```

For each key printed, download the file from the bucket, check it, upload it again from the entry and save. The old object is then a leftover like the others. `content.json` holds your content in clear: delete it when you finish.

**4. Review `orphans.txt`, back up, delete.** Remove from the file any line you want to keep. An object is deleted only after its copy has been downloaded.

```bash
while IFS= read -r key; do
  aws s3 cp --endpoint-url "$ENDPOINT" "s3://$BUCKET/$key" "$SWEEP/backup/$key" < /dev/null \
    && aws s3 rm --endpoint-url "$ENDPOINT" "s3://$BUCKET/$key" < /dev/null
done < "$SWEEP/orphans.txt"
```

**5. Purge the CDN once.** The automatic purge covers only files that BeechCMS deletes itself, so copies of these files, and of files that stopped being public before `CF_ZONE_ID` was set, can stay in Cloudflare's cache for up to a year. Purging the whole zone clears them all; the cache fills again with normal traffic. Use the dashboard (**Caching > Configuration > Purge Everything**) or the API:

```bash
curl -X POST "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/purge_cache" \
  -H "Authorization: Bearer $CF_API_TOKEN" -H "Content-Type: application/json" \
  --data '{"purge_everything":true}'
```

With another CDN, use its own full purge. Copies already in a visitor's browser cannot be recalled and expire by themselves.

**6. Finish.** Repeat step 2: `orphans.txt` must be empty, apart from the lines you chose to keep. Check that a few pages with images still load, then delete `$SWEEP`, which holds copies of files and content.

**Registered files of a type you no longer accept** have a row, so the sweep leaves them alone. Older releases accepted types that today's upload refuses. List them with `d1 "SELECT mime_type, COUNT(*) AS files FROM media_objects GROUP BY mime_type"` and delete the ones you do not want from the Media library, which also checks where they are used and purges the CDN.

---

## Dashboard Media Gallery & Field Integration

The BeechCMS Dashboard integrates media management across several layers:
- **Dashboard Composer Widget (`MediaGalleryWidget`)**: 
  - **All Grid View**: Displays thumbnail previews of the newest files, read from `GET /api/media-library/files` (`folder=all&sort=date`).
  - **Unused View**: Lists the files that no entry, entry template or profile picture references (`unused=true`) and deletes through `POST /api/media-library/files/delete`. The widget is currently disabled in the widget picker.
- **Field Editors (`MediaEdit`)**: Embedded in content entries for single files and multi-asset lists (`branch.type === "file"`). Three ways in: an external link, an upload (drag-and-drop or file picker) and **Choose from library**, which opens the library in a dialog and appears for viewers holding `media:read`. List fields only append what is chosen, without duplicates, and keep their ordering.
  - The field honours `fileOptions.accept` in previews, uploads and links. Image fields keep the offscreen rendering probe (`canRenderImageUrl`); document and any-kind fields check the link's extension, as the server does, and show a file chip instead of a thumbnail for anything that is not an image. An upload above `fileOptions.maxSize` is refused.
  - The picker lists only files the field accepts (kind and size) while still letting the viewer browse every folder. It uploads into the library for viewers holding `media:upload`, and checks that every chosen file still exists before handing the URLs to the field.
- **External URLs are intentional**: a `file` branch accepts any well-formed `http(s)` URL, not only the project's `MEDIA_CDN_URL` or R2 bucket. This matches common headless-CMS behaviour, and anyone with `content:create`/`content:update` can already write arbitrary text or links into other fields, so an origin allowlist would add no real protection. Consumers rendering these URLs (websites, apps) should restrict them on their side, for example with a CSP `img-src` and `media-src` policy or an image-proxy allowlist.
- **`fileOptions.maxSize` is a declared size**: the API never receives file bytes (presigned uploads go straight to R2), so for external URLs `maxSize` is checked only against the `size` the client supplies. The enforced limits are the ones applied when issuing the presigned URL (`MAX_UPLOAD_BYTES`, 50 MB default, 500 MB hard cap).
- **TipTap Rich Text Integration**: Enables inline drag-and-drop and file uploads. Features session-based orphan pruning that automatically issues `DELETE /api/upload/:key` for images uploaded during an editing session if they are discarded before saving.
