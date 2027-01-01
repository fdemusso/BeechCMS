// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Upload feature — presigned R2 uploads and media serving.
 * The Worker never receives file bytes: it acts as auth gatekeeper and signer only.
 */
import { logActivity } from '../../shared/services/activity-log/log-activity'
import { Hono, type Context } from 'hono'
import type { z } from 'zod'
import {
  MEDIA_LIBRARY_ERRORS,
  MEDIA_URL_EXPIRES_PARAM,
  MEDIA_URL_KEY_ID_PARAM,
  MEDIA_URL_SIGNATURE_PARAM,
  getFileTypeByMime,
  isMimeAccepted,
  parseMediaTransformQuery,
  verifyMagicBytes,
  type BeechBucket,
  type IClock,
  type IIdGenerator,
} from '@beechcms/core'
import { AppEnv } from '../../types'
import { deleteMediaFiles } from '../../shared/storage/media-deletion'
import { safeDecodeKey, sanitizeStorageKey } from '../../shared/utils/media-utils'
import { drainMediaReferences, mediaPublicationOf } from '../../shared/services/media/media-reference-index'
import { importObjectKeyPrefix } from '../../shared/storage/import-object-key'
import { zodJson, type ZodJsonRefusal } from '../../shared/utils/zod-json'
import { mediaTransformError, serveTransformedMedia } from './media-transform'
import { refuseProxiedUploadInProduction, requireUploadFile } from './upload.middleware'
import { confirmRequestSchema, firstIssueMessage, presignRequestSchema } from './upload.schema'

const DEFAULT_MAX_UPLOAD_BYTES = 50 * 1024 * 1024
const ABSOLUTE_MAX_UPLOAD_BYTES = 500 * 1024 * 1024
const PRESIGN_TTL_SECONDS = 900
/** Enough for every signature in the file-type registry (the longest, tar `ustar`, sits at offset 257). */
const SIGNATURE_PROBE_BYTES = 512

function resolveMaxUploadBytes(env: { MAX_UPLOAD_BYTES?: string }): number {
  const raw = env.MAX_UPLOAD_BYTES
  if (!raw) return DEFAULT_MAX_UPLOAD_BYTES
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_MAX_UPLOAD_BYTES
  return Math.min(parsed, ABSOLUTE_MAX_UPLOAD_BYTES)
}

function sanitizeFilename(name: string): string {
  const base = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100)
  return base || 'file'
}

function generateObjectKey(originalName: string, clock: IClock, idGenerator: IIdGenerator): string {
  const timestamp = clock.nowSeconds()
  const randomSuffix = idGenerator.uuid().slice(0, 8)
  return `${timestamp}-${randomSuffix}-${sanitizeFilename(originalName)}`
}

function extractOriginalFilename(key: string): string {
  return key.replace(/^\d+(?:-[a-zA-Z0-9]+)?-/, '') || key
}

/** Reads at most `limit` leading bytes of a stored object; the rest of the body is never pulled. */
async function readLeadingBytes(bucket: BeechBucket, key: string, limit: number): Promise<Uint8Array | null> {
  const object = await bucket.get(key)
  if (!object) return null
  if (object.body instanceof ArrayBuffer) return new Uint8Array(object.body.slice(0, limit))

  const reader = object.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (total < limit) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
  }
  await reader.cancel()

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes.subarray(0, limit)
}

/**
 * Drops an object that failed confirmation. It has no media row, so `deleteR2Objects` cannot be
 * used; without this the bytes stay in the bucket and remain servable at /api/media/<key>.
 */
async function discardRejectedUpload(bucket: BeechBucket, key: string): Promise<void> {
  try {
    await bucket.delete(key)
  } catch (err) {
    console.error(`[upload/confirm] failed to delete rejected object ${key}:`, err)
  }
}

// MIME types that browsers can render as active content — must be served as
// attachments to prevent stored-XSS via same-origin script execution.
const FORCE_DOWNLOAD_MIME_PREFIXES = [
  'image/svg',
  'text/',
  'application/xml',
  'application/xhtml',
  'application/javascript',
  'application/x-javascript',
]

function isActiveMimeType(mime: string): boolean {
  const lower = mime.toLowerCase()
  return FORCE_DOWNLOAD_MIME_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

/** A body that is not JSON and a body that breaks a rule are both 400; only the message differs. */
function rejectInvalidBody(context: Context<AppEnv>, error: z.ZodError, cause: ZodJsonRefusal) {
  return context.json({ error: cause === 'malformed' ? 'Invalid JSON body' : firstIssueMessage(error) }, 400)
}

/**
 * Registered as one method chain so the route types reach `AppType` (see `../../routes.ts`).
 */
export const uploadRoutes = new Hono<AppEnv>()

  /**
   * POST /upload — Dev-only proxied upload fallback (used when presigning is unconfigured).
   * Refused in production before the body is read: the Worker must never parse upload bytes there.
   */
  .post('/upload', refuseProxiedUploadInProduction, requireUploadFile, async (c) => {
    const { bucket, mediaRepository: mediaRepo } = c.var

    const fileObj = c.req.valid('form').file
    const filename = fileObj.name || 'upload'
    const mimeType = fileObj.type || 'application/octet-stream'
    const sizeBytes = fileObj.size

    if (!sizeBytes || sizeBytes <= 0) {
      return c.json({ error: 'File is empty' }, 400)
    }

    const maxBytes = resolveMaxUploadBytes(c.env)
    if (sizeBytes > maxBytes) {
      return c.json({ error: `File too large. Max ${maxBytes} bytes` }, 400)
    }

    if (!isMimeAccepted(mimeType, 'any')) {
      return c.json({ error: 'File type not allowed' }, 400)
    }

    const key = generateObjectKey(filename, c.get('clock'), c.get('idGenerator'))

    await bucket.put(key, fileObj.stream(), {
      contentType: mimeType,
    })

    const uploadedBy = c.var.jwtPayload?.sub ?? ''
    const sanitizedFilename = extractOriginalFilename(key)

    await mediaRepo.registerUpload({
      key,
      filename: sanitizedFilename,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      uploaded_by: uploadedBy,
    })

    const jwtPayload = c.get('jwtPayload')
    if (jwtPayload) {
      void c.get('activityLogger').log({
        action: 'upload',
        entityType: 'media',
        entityId: key,
        details: { name: sanitizedFilename, size: sizeBytes, type: mimeType },
        actor: {
          id: jwtPayload.sub,
          email: jwtPayload.email ?? 'unknown',
          name: [jwtPayload.name, jwtPayload.surname].filter(Boolean).join(' ') || null,
        },
      })
    }

    return c.json({ url: bucket.getUrl(key), key }, 200)
  })

  /** POST /upload/presign — Request a presigned URL for direct R2 upload. */
  .post('/upload/presign', zodJson(presignRequestSchema, rejectInvalidBody), async (c) => {
    const { filename, mimeType, sizeBytes, purpose } = c.req.valid('json')

    const maxBytes = resolveMaxUploadBytes(c.env)
    if (sizeBytes > maxBytes) return c.json({ error: `File too large. Max ${maxBytes} bytes` }, 400)
    if (!isMimeAccepted(mimeType, 'any')) return c.json({ error: 'File type not allowed' }, 400)

    const generated = generateObjectKey(filename, c.get('clock'), c.get('idGenerator'))
    const key = purpose === 'import' ? `${importObjectKeyPrefix(c.var.jwtPayload?.sub ?? '')}${generated}` : generated
    const uploadUrl = await c.var.bucket.presignPut(key, {
      expiresIn: PRESIGN_TTL_SECONDS,
      contentType: mimeType,
      contentLength: sizeBytes,
    })

    return c.json({ uploadUrl, key, expiresIn: PRESIGN_TTL_SECONDS }, 200)
  })

  /** POST /upload/confirm — Verify R2 object and record metadata. Idempotent on key. */
  .post('/upload/confirm', zodJson(confirmRequestSchema, rejectInvalidBody), async (c) => {
    const { bucket, mediaRepository: mediaRepo } = c.var
    const { key, folderId } = c.req.valid('json')

    const decoded = safeDecodeKey(key)
    if (!decoded) {
      return c.json({ error: 'Invalid key format' }, 400)
    }

    // Sanitize and validate key format to prevent arbitrary file adoption/traversal
    const sanitizedKey = sanitizeStorageKey(decoded)
    if (!sanitizedKey || !/^\d+(?:-[a-zA-Z0-9]+)?-[a-zA-Z0-9._-]+$/.test(sanitizedKey)) {
      return c.json({ error: 'Invalid key format' }, 400)
    }

    const existing = await mediaRepo.getByKey(sanitizedKey)
    if (existing) return c.json({ url: bucket.getUrl(sanitizedKey) }, 200)

    const head = await bucket.head(sanitizedKey)
    if (!head) return c.json({ error: 'Object not found in storage' }, 404)

    const size = head.size ?? 0
    const maxBytes = resolveMaxUploadBytes(c.env)
    if (size > maxBytes) {
      await discardRejectedUpload(bucket, sanitizedKey)
      return c.json({ error: `File too large. Max ${maxBytes} bytes` }, 400)
    }

    const mime = head.contentType ?? 'application/octet-stream'
    if (!isMimeAccepted(mime, 'any')) {
      await discardRejectedUpload(bucket, sanitizedKey)
      return c.json({ error: 'File type not allowed' }, 400)
    }

    // The Content-Type header is client-chosen at PUT time; only binary formats carry a signature to check.
    if (getFileTypeByMime(mime.split(';')[0].trim().toLowerCase())?.isBinary) {
      const leading = await readLeadingBytes(bucket, sanitizedKey, SIGNATURE_PROBE_BYTES)
      if (!leading) return c.json({ error: 'Object not found in storage' }, 404)
      if (!verifyMagicBytes(leading, mime).valid) {
        await discardRejectedUpload(bucket, sanitizedKey)
        return c.json({ error: 'File content does not match its declared type' }, 400)
      }
    }

    const uploadedBy = c.var.jwtPayload?.sub ?? ''
    const filename = extractOriginalFilename(sanitizedKey)

    // A racing confirmation that lost the insert has nothing left to do; the winner logs the upload.
    const registered = await mediaRepo.registerUpload({
      key: sanitizedKey,
      filename,
      mime_type: mime,
      size_bytes: size,
      uploaded_by: uploadedBy,
    }, folderId ?? null)
    if (!registered) {
      // The object stays in storage so the client can confirm again into another folder.
      if (!(await mediaRepo.getByKey(sanitizedKey))) return c.json({ error: MEDIA_LIBRARY_ERRORS.FOLDER_NOT_FOUND }, 404)
      return c.json({ url: bucket.getUrl(sanitizedKey) }, 200)
    }

    const jwtPayload = c.get('jwtPayload')
    if (jwtPayload) {
      void c.get('activityLogger').log({
        action: 'upload',
        entityType: 'media',
        entityId: sanitizedKey,
        details: { name: filename, size, type: mime },
        actor: {
          id: jwtPayload.sub,
          email: jwtPayload.email ?? 'unknown',
          name: [jwtPayload.name, jwtPayload.surname].filter(Boolean).join(' ') || null,
        },
      })
    }

    return c.json({ url: bucket.getUrl(sanitizedKey) }, 200)
  })

  /** GET /upload/download-url/:key — Presigned read URL for a tracked file. `media:read@*` (route gate) is the whole decision. */
  .get('/upload/download-url/:key', async (c) => {
    const rawKey = c.req.param('key')
    if (!rawKey) return c.json({ error: 'Missing key' }, 400)

    const decoded = safeDecodeKey(rawKey)
    if (!decoded) return c.json({ error: 'Invalid key' }, 400)

    // Sanitize path parameter to prevent path traversal and restrict to standard storage characters
    const key = sanitizeStorageKey(decoded)
    if (!key) return c.json({ error: 'Invalid key' }, 400)

    // Retrieve the file metadata to check existence
    const media = await c.var.mediaRepository.getByKey(key).catch(() => null)
    if (!media) {
      return c.json({ error: 'Media not found' }, 404)
    }

    const head = await c.var.bucket.head(key)
    if (!head) return c.json({ error: 'Object not found' }, 404)

    const downloadUrl = await c.var.bucket.presignGet(key, { expiresIn: PRESIGN_TTL_SECONDS })
    return c.json({ downloadUrl, expiresIn: PRESIGN_TTL_SECONDS }, 200)
  })

  /** DELETE /upload/:key */
  .delete('/upload/:key', async (c) => {
    const rawKey = c.req.param('key')
    if (!rawKey) return c.json({ error: 'Missing key' }, 400)

    const decoded = safeDecodeKey(rawKey)
    if (!decoded) return c.json({ error: 'Invalid key' }, 400)

    // Sanitize path parameter to prevent path traversal and restrict to standard storage characters
    const key = sanitizeStorageKey(decoded)
    if (!key) return c.json({ error: 'Invalid key' }, 400)

    // Read before the delete: the activity entry keeps the file's name, size and type.
    const media = await c.var.mediaRepository.getByKey(key).catch(() => null)

    // No acknowledgement path here: a file in use is deleted only through POST /api/media-library/files/delete.
    const result = await deleteMediaFiles(c, [key], null)
    if (!result.ok) {
      switch (result.reason) {
        case 'not-found':
          return c.json({ error: 'Media not found' }, 404)
        case 'forbidden':
          return c.json({ error: 'Forbidden' }, 403)
        case 'in-use':
          return c.json({ error: MEDIA_LIBRARY_ERRORS.FILE_IN_USE }, 409)
        case 'usage-unavailable':
          return c.json({ error: MEDIA_LIBRARY_ERRORS.USAGE_UNAVAILABLE }, 503)
      }
    }

    const [outcome] = result.outcomes
    if (outcome.status === 'failed') {
      return c.json({ error: MEDIA_LIBRARY_ERRORS.DELETE_FAILED, reason: outcome.reason }, 500)
    }
    logActivity(c, { action: 'delete', entityType: 'media', entityId: key, details: { name: media?.filename, size: media?.size_bytes, type: media?.mime_type } })
    return c.json({ success: true }, 200)
  })

const PUBLIC_MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable'

/** Who may read a registered file: anyone, the holder of a grant (for `maxAge` more seconds), or nobody. */
type MediaAccess = { kind: 'public' } | { kind: 'granted'; maxAge: number } | { kind: 'denied' }

/**
 * A file is public while a public field of a live entry references it; otherwise only a valid grant, minted by the
 * authenticated API for a caller already allowed to read the entry, opens it. A denied read first recomputes one
 * batch of pending references: an entry published a moment ago may still be waiting for its recompute.
 */
async function resolveMediaAccess(c: Context<AppEnv>, key: string, params: URLSearchParams): Promise<MediaAccess> {
  const references = c.var.mediaReferenceRepository
  if (await references.isPublic(key)) return { kind: 'public' }

  const exp = params.get(MEDIA_URL_EXPIRES_PARAM) ?? undefined
  const sig = params.get(MEDIA_URL_SIGNATURE_PARAM) ?? undefined
  const kid = params.get(MEDIA_URL_KEY_ID_PARAM) ?? undefined
  const remaining = exp && sig && kid ? await c.var.mediaUrlSigner?.remainingSeconds(key, { kid, exp, sig }) : null
  if (remaining) return { kind: 'granted', maxAge: remaining }

  const registry = c.var.seedRegistry
  if (!registry) return { kind: 'denied' }
  await drainMediaReferences({ repository: references, registry, publication: mediaPublicationOf(c.env) }, 1)
  return (await references.isPublic(key)) ? { kind: 'public' } : { kind: 'denied' }
}

/** Serve a file from storage (used by the public /api/media/:key route). */
export async function serveMediaHandler(c: Context<AppEnv>): Promise<Response> {
  const rawKey = c.req.param('key')
  if (!rawKey) return new Response('Missing key', { status: 400 })

  const decoded = safeDecodeKey(rawKey)
  if (!decoded) return new Response('Invalid key', { status: 400 })

  const key = sanitizeStorageKey(decoded)
  if (!key) return new Response('Invalid key', { status: 400 })

  // Decided before any storage I/O: an invalid transform request must not cost an R2 read.
  const params = new URL(c.req.url).searchParams
  const transformQuery = parseMediaTransformQuery(params)
  if (transformQuery.kind === 'invalid') return mediaTransformError(c, 400, transformQuery.code)

  try {
    // The registry is the allowlist: a bucket object with no row (never confirmed, or rejected at
    // confirm) is not served. Checked before any R2 read and before the edge-cache branch of transforms.
    if (!(await c.var.mediaRepository.getByKey(key))) return new Response('Not found', { status: 404 })

    // A private file answers exactly like a missing one, so the route never confirms that a key exists.
    const access = await resolveMediaAccess(c, key, params)
    if (access.kind === 'denied') return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
    const cacheControl = access.kind === 'public' ? PUBLIC_MEDIA_CACHE_CONTROL : `private, max-age=${access.maxAge}`

    if (transformQuery.kind === 'transform') {
      const caching = access.kind === 'public' ? { shared: true as const } : { shared: false as const, cacheControl }
      return await serveTransformedMedia(c, key, transformQuery.request, caching)
    }

    const object = await c.var.bucket.get(key)
    if (!object) return new Response('Not found', { status: 404 })
    const headers = new Headers()
    const originalMime = object.contentType ?? 'application/octet-stream'
    const filename = extractOriginalFilename(key)

    if (isActiveMimeType(originalMime)) {
      headers.set('Content-Type', 'application/octet-stream')
      headers.set('Content-Disposition', `attachment; filename="${filename}"`)
    } else {
      headers.set('Content-Type', originalMime)
    }

    headers.set('Content-Security-Policy', "default-src 'none'; sandbox")
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Cache-Control', cacheControl)
    return new Response(object.body, { status: 200, headers })
  } catch (err) {
    console.error(`[serveMediaHandler] Error serving file ${key}:`, err)
    return new Response('Internal error', { status: 500 })
  }
}
