// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Tells the operator when private files are reachable without the Worker deciding anything, which happens when
 * `MEDIA_CDN_URL` fronts the bucket instead of the Worker (or the bucket itself is public). It requests the
 * bucket-direct URL of one private file, with no grant, and reads the status.
 *
 * `MEDIA_CDN_URL` is operator configuration, never request input, and the probe only reads a status: it sends
 * no credentials, follows no redirect and gives up after {@link MEDIA_EXPOSURE_PROBE_TIMEOUT_MS}.
 *
 * @see docs/features/media-engine.md#who-can-read-a-file
 */
import type { IMediaReferenceRepository } from '@beechcms/core'

export const MEDIA_EXPOSURE_PROBE_TIMEOUT_MS = 3000

export type MediaExposureState = 'exposed' | 'not_exposed' | 'unknown'

export type MediaExposureReason =
  | 'cdn-serves-private-file'
  | 'private-file-protected'
  | 'no-cdn'
  | 'no-private-file'
  | 'invalid-cdn-url'
  | 'probe-inconclusive'

export interface MediaExposureReport {
  state: MediaExposureState
  reason: MediaExposureReason
  /** The private file the probe asked for, or `null` when nothing was probed. */
  probedKey: string | null
  /** Why the files are reachable (`exposed` only). */
  cause: string | null
  /** What to change (`exposed` only). */
  remediation: string | null
}

const EXPOSED_CAUSE =
  'A private file answered 200 at its bucket-direct URL without a signed URL: MEDIA_CDN_URL (or the bucket) serves files without the Worker deciding who may read them.'
const EXPOSED_REMEDIATION =
  'Point the CDN origin at this Worker so media is served from MEDIA_CDN_URL/api/media/<key>, and close public access on the bucket (turn off r2.dev and remove custom domains bound to it). Then purge the CDN cache.'

/** A status that means the file was not served to an anonymous request. */
const REFUSED_STATUSES = new Set([401, 403, 404, 410])

function report(state: MediaExposureState, reason: MediaExposureReason, probedKey: string | null = null): MediaExposureReport {
  const exposed = state === 'exposed'
  return { state, reason, probedKey, cause: exposed ? EXPOSED_CAUSE : null, remediation: exposed ? EXPOSED_REMEDIATION : null }
}

function probeUrl(cdnUrl: string, key: string): string | null {
  let base: URL
  try {
    base = new URL(cdnUrl)
  } catch {
    return null
  }
  if ((base.protocol !== 'https:' && base.protocol !== 'http:') || base.username !== '' || base.password !== '') return null
  const path = key.split('/').map(encodeURIComponent).join('/')
  return `${base.origin}${base.pathname.replace(/\/+$/, '')}/${path}`
}

export async function probeMediaExposure(
  cdnUrl: string | undefined,
  mediaReferences: IMediaReferenceRepository,
): Promise<MediaExposureReport> {
  const configured = cdnUrl?.trim()
  if (!configured) return report('unknown', 'no-cdn')

  const file = await mediaReferences.findPrivateFile()
  if (!file) return report('unknown', 'no-private-file')

  const url = probeUrl(configured, file.key)
  if (!url) return report('unknown', 'invalid-cdn-url')

  let response: Response
  try {
    response = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(MEDIA_EXPOSURE_PROBE_TIMEOUT_MS) })
  } catch {
    return report('unknown', 'probe-inconclusive', file.key)
  }
  // The body is never needed: free the connection.
  void response.body?.cancel()

  if (response.ok) {
    // A web page answering for a file that is not one is a catch-all route, not the file being served.
    const answeredWithPage = /^text\/html\b/i.test(response.headers.get('Content-Type') ?? '') && !/^text\/html\b/i.test(file.mimeType)
    return answeredWithPage ? report('unknown', 'probe-inconclusive', file.key) : report('exposed', 'cdn-serves-private-file', file.key)
  }
  if (REFUSED_STATUSES.has(response.status)) return report('not_exposed', 'private-file-protected', file.key)
  return report('unknown', 'probe-inconclusive', file.key)
}
