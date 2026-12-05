// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from 'vitest'
import {
  PUBLIC_READ_EDGE_RETENTION_SECONDS,
  publicReadCacheControl,
  serveAndStore,
  serveStored,
  withUncachedClientHeaders,
} from './cache-utils'

const HEADERS = { etag: '"abc"', cacheControl: 'public, max-age=0, must-revalidate' }

function edgeCacheStub() {
  const put = vi.fn().mockResolvedValue(undefined)
  const waitUntil = vi.fn()
  return { put, waitUntil, edgeCache: { cache: { put } as unknown as Cache, executionCtx: { waitUntil } } }
}

describe('publicReadCacheControl', () => {
  it('revalidates on every read when PUBLIC_READ_MAX_AGE is unset or blank', () => {
    expect(publicReadCacheControl(undefined)).toBe('public, max-age=0, must-revalidate')
    expect(publicReadCacheControl('  ')).toBe('public, max-age=0, must-revalidate')
  })

  it('uses a valid PUBLIC_READ_MAX_AGE as the client window', () => {
    expect(publicReadCacheControl('120')).toBe('public, max-age=120')
  })

  it('falls back to revalidation for a value that is not a whole number of seconds in range', () => {
    for (const bad of ['-5', '0', '1.5', 'abc', '86401']) {
      expect(publicReadCacheControl(bad)).toBe('public, max-age=0, must-revalidate')
    }
  })
})

describe('serveAndStore', () => {
  it('serves the miss with the client headers and stores a copy under the edge retention', async () => {
    const { put, waitUntil, edgeCache } = edgeCacheStub()
    const key = new Request('http://localhost/x?__beech_rev=abc')
    const response = new Response('body', { status: 200, headers: { 'X-Test': 'true' } })

    const served = serveAndStore(edgeCache, key, response, HEADERS)

    await waitUntil.mock.calls[0][0]
    const [storedKey, stored] = put.mock.calls[0] as [Request, Response]
    expect(served.headers.get('Cache-Control')).toBe(HEADERS.cacheControl)
    expect(served.headers.get('ETag')).toBe('"abc"')
    expect(served.headers.get('X-Beech-Cache')).toBe('MISS')
    expect(await served.text()).toBe('body')
    expect(storedKey).toBe(key)
    expect(stored.headers.get('Cache-Control')).toBe(`public, max-age=${PUBLIC_READ_EDGE_RETENTION_SECONDS}`)
    expect(stored.headers.get('ETag')).toBe('"abc"')
    expect(stored.headers.get('X-Test')).toBe('true')
    expect(stored.headers.get('X-Beech-Cache')).toBeNull()
    expect(await stored.text()).toBe('body')
  })
})

describe('serveStored', () => {
  it('replaces the retention header with the client one, so a hit and a miss cache alike downstream', async () => {
    const stored = new Response('body', { headers: { 'Cache-Control': `public, max-age=${PUBLIC_READ_EDGE_RETENTION_SECONDS}`, ETag: '"old"' } })

    const served = serveStored(stored, HEADERS)

    expect(served.headers.get('Cache-Control')).toBe(HEADERS.cacheControl)
    expect(served.headers.get('ETag')).toBe('"abc"')
    expect(served.headers.get('X-Beech-Cache')).toBe('HIT')
    expect(await served.text()).toBe('body')
  })
})

describe('withUncachedClientHeaders', () => {
  it('sets the client Cache-Control and no ETag for a read that skipped the edge cache', () => {
    const response = new Response('body', { status: 200 })

    const result = withUncachedClientHeaders(response, HEADERS.cacheControl, true)

    expect(result.headers.get('Cache-Control')).toBe(HEADERS.cacheControl)
    expect(result.headers.get('ETag')).toBeNull()
    expect(result.headers.get('X-Beech-Cache')).toBe('BYPASS')
  })

  it('reports no cache status when there is no edge cache at all', () => {
    const result = withUncachedClientHeaders(new Response('body'), HEADERS.cacheControl, false)

    expect(result.headers.get('X-Beech-Cache')).toBeNull()
  })
})
