// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { resolveEdgeCache, type EdgeCache } from '../../shared/utils/edge-cache'

export { resolveEdgeCache }

/**
 * How long the edge keeps an entry. Correctness does not depend on it: the key carries the revision, so an
 * entry is valid for as long as its key can be formed. It bounds only what the key cannot see (a changed
 * environment variable), and lets entries of superseded revisions leave the cache.
 */
export const PUBLIC_READ_EDGE_RETENTION_SECONDS = 300

/** Longest `PUBLIC_READ_MAX_AGE` accepted: one day. */
const MAX_CLIENT_MAX_AGE_SECONDS = 86_400

/**
 * `Cache-Control` for the client. Default: store, but revalidate every time. The ETag makes that cheap
 * (a `304` after one revision read), and it is what lets a write show up on the next read instead of after a
 * fixed window. `PUBLIC_READ_MAX_AGE` (seconds) lets an operator trade that freshness for fewer requests.
 */
export function publicReadCacheControl(maxAge: string | undefined): string {
  const seconds = maxAge === undefined || maxAge.trim() === '' ? 0 : Number(maxAge)
  if (!Number.isInteger(seconds) || seconds <= 0 || seconds > MAX_CLIENT_MAX_AGE_SECONDS) {
    return 'public, max-age=0, must-revalidate'
  }
  return `public, max-age=${seconds}`
}

/** Response header naming what the edge cache did, for operators and tests. */
export const CACHE_STATUS_HEADER = 'X-Beech-Cache'

export type PublicReadCacheStatus = 'HIT' | 'MISS' | 'BYPASS' | 'REVALIDATED'

type CacheEntryHeaders = { readonly etag: string; readonly cacheControl: string }

function withClientHeaders(response: Response, { etag, cacheControl }: CacheEntryHeaders, status: PublicReadCacheStatus | null): Response {
  const headers = new Headers(response.headers)
  headers.set('ETag', etag)
  headers.set('Cache-Control', cacheControl)
  if (status) headers.set(CACHE_STATUS_HEADER, status)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/** Serves a miss with the client headers and stores a copy, so the next read at this revision is a hit. */
export function serveAndStore(
  edgeCache: NonNullable<EdgeCache>,
  cacheKey: Request,
  response: Response,
  headers: CacheEntryHeaders,
): Response {
  // Clone first: building the served response takes over `response.body`.
  const copy = response.clone()
  const served = withClientHeaders(response, headers, 'MISS')
  const stored = withClientHeaders(copy, { ...headers, cacheControl: `public, max-age=${PUBLIC_READ_EDGE_RETENTION_SECONDS}` }, null)
  edgeCache.executionCtx.waitUntil(edgeCache.cache.put(cacheKey, stored))
  return served
}

/** A stored entry, re-headed for the client: the retention header must not leak out. */
export function serveStored(stored: Response, headers: CacheEntryHeaders): Response {
  return withClientHeaders(stored, headers, 'HIT')
}

/**
 * A read that skipped the edge cache still tells clients how to cache it. `bypassed` is true when an edge cache
 * exists but could not be used for this read; without one (local runs) no status is reported.
 */
export function withUncachedClientHeaders(response: Response, cacheControl: string, bypassed: boolean): Response {
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', cacheControl)
  if (bypassed) headers.set(CACHE_STATUS_HEADER, 'BYPASS')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
