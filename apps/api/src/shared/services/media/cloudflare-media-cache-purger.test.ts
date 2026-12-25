// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MEDIA_PURGE_BATCH_SIZE } from '@beechcms/core'
import { CloudflareMediaCachePurger, createMediaCachePurger, NoopMediaCachePurger } from './cloudflare-media-cache-purger'

const keysOf = (count: number): string[] => Array.from({ length: count }, (_, index) => `1767225600-${index}-photo.png`)

describe('CloudflareMediaCachePurger', () => {
  let requests: Array<{ url: string; prefixes: string[]; authorization: string | null }>
  let respond: (call: number) => Response

  beforeEach(() => {
    requests = []
    respond = () => Response.json({ success: true, errors: [] })
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      requests.push({
        url,
        prefixes: (JSON.parse(String(init.body)) as { prefixes: string[] }).prefixes,
        authorization: new Headers(init.headers).get('Authorization'),
      })
      return respond(requests.length)
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const purger = (hosts = ['media.example.test']) => new CloudflareMediaCachePurger({ zoneId: 'zone-1', apiToken: 'token-1', hosts })

  it('purges a key by prefix on every host, with the token and zone it was given', async () => {
    const subject = purger(['media.example.test', 'cdn.example.test'])

    const outcome = await subject.purge(['a/b c.png'])

    expect(requests).toEqual([{
      url: 'https://api.cloudflare.com/client/v4/zones/zone-1/purge_cache',
      prefixes: ['media.example.test/api/media/a/b%20c.png', 'cdn.example.test/api/media/a/b%20c.png'],
      authorization: 'Bearer token-1',
    }])
    expect(outcome).toEqual({ purged: ['a/b c.png'], failed: [], rateLimited: false })
  })

  it('sends at most 30 prefixes per request', async () => {
    const subject = purger()

    const outcome = await subject.purge(keysOf(MEDIA_PURGE_BATCH_SIZE * 2 + 1))

    expect(requests.map((request) => request.prefixes.length)).toEqual([30, 30, 1])
    expect(outcome.purged).toHaveLength(61)
  })

  it('counts the prefixes of every host against the 30 of a request', async () => {
    const subject = purger(['media.example.test', 'cdn.example.test'])

    await subject.purge(keysOf(16))

    expect(requests.map((request) => request.prefixes.length)).toEqual([30, 2])
  })

  it('stops at a rate limit and reports every key it did not purge', async () => {
    respond = (call) => call === 1
      ? Response.json({ success: true, errors: [] })
      : Response.json({ success: false, errors: [{ code: 1134 }] }, { status: 429 })
    const keys = keysOf(70)

    const outcome = await purger().purge(keys)

    expect(requests).toHaveLength(2)
    expect(outcome.rateLimited).toBe(true)
    expect(outcome.purged).toEqual(keys.slice(0, 30))
    expect(outcome.failed).toEqual(keys.slice(30))
  })

  it('treats Cloudflare error 1134 as a rate limit whatever the HTTP status', async () => {
    respond = () => Response.json({ success: false, errors: [{ code: 1134 }] }, { status: 400 })

    const outcome = await purger().purge(keysOf(1))

    expect(outcome.rateLimited).toBe(true)
  })

  it('reports a refused request as failed and goes on with the next batch', async () => {
    respond = (call) => call === 1 ? Response.json({ success: false, errors: [{ code: 10000 }] }, { status: 403 }) : Response.json({ success: true, errors: [] })
    const keys = keysOf(31)

    const outcome = await purger().purge(keys)

    expect(requests).toHaveLength(2)
    expect(outcome).toEqual({ purged: keys.slice(30), failed: keys.slice(0, 30), rateLimited: false })
  })

  it('reports a network failure as failed instead of throwing', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })

    const outcome = await purger().purge(['k.png'])

    expect(outcome).toEqual({ purged: [], failed: ['k.png'], rateLimited: false })
  })
})

describe('createMediaCachePurger', () => {
  it('is a no-op that counts every key as purged without the zone and the token', async () => {
    const purger = createMediaCachePurger({ MEDIA_BASE_URL: 'https://media.example.test' })

    const outcome = await purger.purge(['k.png'])

    expect(purger).toBeInstanceOf(NoopMediaCachePurger)
    expect(purger.enabled).toBe(false)
    expect(outcome).toEqual({ purged: ['k.png'], failed: [], rateLimited: false })
  })

  it('is the Cloudflare purger once the zone, the token and a media host are set', () => {
    const purger = createMediaCachePurger({ CF_ZONE_ID: 'z', CF_API_TOKEN: 't', MEDIA_CDN_URL: 'https://cdn.example.test' })

    expect(purger).toBeInstanceOf(CloudflareMediaCachePurger)
    expect(purger.enabled).toBe(true)
  })

  it('falls back to the no-op, with a warning, when no media host is configured', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const purger = createMediaCachePurger({ CF_ZONE_ID: 'z', CF_API_TOKEN: 't' })

    expect(purger).toBeInstanceOf(NoopMediaCachePurger)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
