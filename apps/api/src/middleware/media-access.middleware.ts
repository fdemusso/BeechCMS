// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * The two sides of private media at the HTTP boundary.
 *
 * `mediaGrantMiddleware` (authenticated routers only) gives callers working URLs for private files and keeps
 * those grants out of storage: every media URL in a JSON response gets a fresh short-lived grant, and the grants
 * are stripped from a JSON request body, so a URL read from the API and saved back is stored canonical. The public
 * API needs neither: it returns only public fields, whose files are public.
 *
 * `mediaReferenceDrainMiddleware` (every route) recomputes the public references of the entries a write marked,
 * after the response, so a file becomes public as soon as its entry is published. A file that stopped being public
 * (or was deleted) is then purged from the CDN cache: the references drain queues it, the purge drain sends it.
 *
 * @see docs/features/media-engine.md#who-can-read-a-file
 */
import { createMiddleware } from 'hono/factory'
import type { Context } from 'hono'
import { MEDIA_URL_EXPIRES_PARAM, MEDIA_URL_KEY_ID_PARAM, MEDIA_URL_SIGNATURE_PARAM, type IMediaUrlSigner, type MediaUrlSignature } from '@beechcms/core'
import type { AppEnv } from '../types'
import { rewriteWorkerMediaUrls } from '../shared/utils/media-utils'
import { drainMediaPurges } from '../shared/services/media/media-purge-drain'
import { drainMediaReferences, mediaPublicationOf } from '../shared/services/media/media-reference-index'

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * The origins an absolute URL may carry to address this Worker's media route: the request's own, `MEDIA_BASE_URL`
 * and `MEDIA_CDN_URL` (the CDN fronts the Worker, so its `/api/media/` URLs get and lose grants like any other).
 */
function workerOrigins(context: Context<AppEnv>): Set<string> {
  const origins = new Set([new URL(context.req.url).origin.toLowerCase()])
  for (const configured of [context.env.MEDIA_BASE_URL, context.env.MEDIA_CDN_URL]) {
    const value = configured?.trim()
    if (!value) continue
    try {
      origins.add(new URL(value).origin.toLowerCase())
    } catch {
      // An invalid setting never produced a media URL to recognize.
    }
  }
  return origins
}

function isJson(contentType: string | null | undefined): boolean {
  return /^application\/(?:[\w.+-]*\+)?json\b/i.test(contentType ?? '')
}

function withoutGrant(query: URLSearchParams): URLSearchParams {
  query.delete(MEDIA_URL_EXPIRES_PARAM)
  query.delete(MEDIA_URL_SIGNATURE_PARAM)
  query.delete(MEDIA_URL_KEY_ID_PARAM)
  return query
}

async function stripGrantsFromBody(context: Context<AppEnv>, origins: ReadonlySet<string>): Promise<void> {
  const request = context.req.raw
  if (!BODY_METHODS.has(request.method) || !isJson(request.headers.get('Content-Type')) || !request.body) return
  const text = await request.clone().text()
  if (!text.includes(`${MEDIA_URL_SIGNATURE_PARAM}=`)) return
  const canonical = await rewriteWorkerMediaUrls(text, origins, (_key, query) => withoutGrant(query))
  if (canonical === text) return
  const headers = new Headers(request.headers)
  headers.delete('Content-Length')
  // Nothing has read the body yet (validators run in the routes), so swapping the request is invisible to them.
  context.req.raw = new Request(request, { body: canonical, headers })
}

async function grantResponseUrls(context: Context<AppEnv>, signer: IMediaUrlSigner, origins: ReadonlySet<string>): Promise<void> {
  const response = context.res
  // A download (an export) is a copy for elsewhere: it keeps canonical URLs, not grants that expire.
  if (!isJson(response.headers.get('Content-Type')) || /attachment/i.test(response.headers.get('Content-Disposition') ?? '')) return
  const text = await response.clone().text()
  const grants = new Map<string, Promise<MediaUrlSignature>>()
  const granted = await rewriteWorkerMediaUrls(text, origins, async (key, query) => {
    let grant = grants.get(key)
    if (!grant) {
      grant = signer.sign(key)
      grants.set(key, grant)
    }
    const { kid, exp, sig } = await grant
    const next = withoutGrant(query)
    next.set(MEDIA_URL_KEY_ID_PARAM, kid)
    next.set(MEDIA_URL_EXPIRES_PARAM, exp)
    next.set(MEDIA_URL_SIGNATURE_PARAM, sig)
    return next
  })
  if (granted === text) return
  const headers = new Headers(response.headers)
  headers.delete('Content-Length')
  // The body now changes with the grant window: an ETag of the canonical body would let a client revalidate
  // into grants that have expired.
  headers.delete('ETag')
  context.res = new Response(granted, { status: response.status, statusText: response.statusText, headers })
}

export const mediaGrantMiddleware = () =>
  createMiddleware<AppEnv>(async (context, next) => {
    const signer = context.get('mediaUrlSigner')
    if (!signer) return next()
    const origins = workerOrigins(context)
    await stripGrantsFromBody(context, origins)
    await next()
    await grantResponseUrls(context, signer, origins)
  })

export const mediaReferenceDrainMiddleware = () =>
  createMiddleware<AppEnv>(async (context, next) => {
    await next()
    if (!BODY_METHODS.has(context.req.method)) return
    const registry = context.get('seedRegistry')
    if (!registry) return
    const drained = drainMediaReferences({
      repository: context.get('mediaReferenceRepository'),
      registry,
      publication: mediaPublicationOf(context.env),
    }).catch((error: unknown) => {
      // The cron drains whatever is left; until then the entry's new files stay private (fail closed).
      console.error('[BeechCMS] Could not recompute the public media references after a write.', error)
    }).then(() => drainMediaPurges({ queue: context.get('mediaPurgeQueue'), purger: context.get('mediaCachePurger') }))
      .catch((error: unknown) => {
        // The queue keeps whatever was not purged; the cron retries.
        console.error('[BeechCMS] Could not purge the media cache after a write.', error)
      })
    context.get('scheduler').waitUntil(drained)
  })
