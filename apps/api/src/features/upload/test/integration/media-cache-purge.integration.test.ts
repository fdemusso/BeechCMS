// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Upload slice — purging the CDN cache of files that stop being public, integration tier (real D1, real R2).
 * Public files are cached for a year, so a file that stops being public (or is deleted) must be purged from the
 * CDN. Only the outbound Cloudflare call is faked; the queue, the index and the drains are the real ones.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import type { MediaFilesInUseResponse } from '@beechcms/core'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const PNG_1X1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
const MEDIA_BASE_URL = 'https://media.example.test'
const CDN = 'https://cdn.example.test'
const PURGE_URL = 'https://api.cloudflare.com/client/v4/zones/zone-1/purge_cache'

interface UploadBody { url: string; key: string }
interface EntryBody { id: string }
interface PurgeCall { prefixes: string[]; authorization: string | null }

describe('upload slice — media cache purge integration (real D1, real R2, faked Cloudflare call)', () => {
  let harness: TestHarness
  let admin: TestClient
  let scheduled: Promise<unknown>[]
  let purgeCalls: PurgeCall[]
  let answer: () => Response

  const ok = () => Response.json({ success: true, errors: [] })

  beforeEach(async () => {
    __resetSeedRegistryCache()
    scheduled = []
    purgeCalls = []
    answer = ok
    const realFetch = globalThis.fetch.bind(globalThis)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.startsWith('https://api.cloudflare.com/')) return realFetch(input, init)
      expect(url).toBe(PURGE_URL)
      const body = JSON.parse(String(init?.body)) as { prefixes: string[] }
      purgeCalls.push({ prefixes: body.prefixes, authorization: new Headers(init?.headers).get('Authorization') })
      return answer()
    })
    harness = await createTestHarness({
      db: env.DB,
      env: {
        MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET,
        MEDIA_BASE_URL,
        MEDIA_CDN_URL: CDN,
        CF_ZONE_ID: 'zone-1',
        CF_API_TOKEN: 'purge-token',
      },
      createApp: (authProviders) => createBeechApp({
        seeds: [],
        authProviders,
        scheduler: { waitUntil: (work) => { scheduled.push(work) } },
      }),
    })
    admin = await harness.asUser('admin')
    // The harness emptied the content tables, which drops the references the previous test left in the index and
    // queues their files. Let that settle so each test starts from a quiet queue and no recorded call.
    await quietWrite()
    await env.DB.prepare('DELETE FROM media_purge_pending').run()
    purgeCalls = []
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** Waits for the work the last request scheduled after its response (the index recompute and the purge drain). */
  async function settle(): Promise<void> {
    await Promise.all(scheduled.splice(0))
  }

  /** A write that changes nothing but runs the drains scheduled after every write. */
  async function quietWrite(): Promise<void> {
    await admin.delete('/api/upload/none')
    await settle()
  }

  async function upload(name: string): Promise<UploadBody> {
    const form = new FormData()
    form.set('file', new File([PNG_1X1], name, { type: 'image/png' }))
    const response = await admin.request('/api/upload', { method: 'POST', body: form })
    expect(response.status).toBe(200)
    return response.json<UploadBody>()
  }

  async function publish(slug: string, image: string): Promise<EntryBody> {
    const response = await admin.post('/api/content/posts', { title: slug, slug, status: 'published', image })
    expect(response.status).toBe(201)
    await settle()
    return response.json<EntryBody>()
  }

  async function unpublish(id: string): Promise<void> {
    const response = await admin.put(`/api/content/posts/${id}`, { status: 'draft' })
    expect(response.status).toBe(200)
    await settle()
  }

  async function queuedKeys(): Promise<string[]> {
    const { results } = await env.DB.prepare('SELECT object_key FROM media_purge_pending ORDER BY object_key').all<{ object_key: string }>()
    return results.map((row) => row.object_key)
  }

  function prefixesOf(key: string): string[] {
    return [`cdn.example.test/api/media/${key}`, `media.example.test/api/media/${key}`].sort()
  }

  it('unpublishing the entry that made a file public purges the file from the CDN, variants included', async () => {
    const file = await upload('cover.png')
    const entry = await publish('cover-post', file.url)
    expect(purgeCalls).toHaveLength(0)

    await unpublish(entry.id)

    expect(purgeCalls).toHaveLength(1)
    expect(purgeCalls[0]?.prefixes.slice().sort()).toEqual(prefixesOf(file.key))
    expect(purgeCalls[0]?.authorization).toBe('Bearer purge-token')
    expect(await queuedKeys()).toEqual([])
  })

  it('a purge the CDN refused stays queued and the next drain sends it again', async () => {
    const file = await upload('cover.png')
    const entry = await publish('refused-post', file.url)
    answer = () => Response.json({ success: false, errors: [{ code: 1134, message: 'rate limited' }] }, { status: 429 })

    await unpublish(entry.id)

    expect(purgeCalls).toHaveLength(1)
    expect(await queuedKeys()).toEqual([file.key])

    // The backoff has elapsed and Cloudflare answers again: the drain after the next write finishes the job.
    answer = ok
    harness.clock.advance(2 * 60 * 1000)
    await quietWrite()

    expect(purgeCalls).toHaveLength(2)
    expect(purgeCalls[1]?.prefixes.slice().sort()).toEqual(prefixesOf(file.key))
    expect(await queuedKeys()).toEqual([])
  })

  it('a file another published entry still references is not purged', async () => {
    const file = await upload('shared.png')
    const first = await publish('shared-first', file.url)
    await publish('shared-second', file.url)

    await unpublish(first.id)

    expect(purgeCalls).toHaveLength(0)
    expect(await queuedKeys()).toEqual([])
  })

  it('deleting a file purges it from the CDN', async () => {
    const file = await upload('doomed.png')
    await publish('doomed-post', file.url)
    // A file in use is deleted only by confirming the usage the refusal reported.
    const refusal = await admin.post('/api/media-library/files/delete', { keys: [file.key] })
    const { usageToken } = await refusal.json<MediaFilesInUseResponse>()

    const response = await admin.post('/api/media-library/files/delete', { keys: [file.key], confirmUsage: usageToken })
    expect(response.status).toBe(200)
    await settle()

    expect(purgeCalls).toHaveLength(1)
    expect(purgeCalls[0]?.prefixes.slice().sort()).toEqual(prefixesOf(file.key))
    expect(await queuedKeys()).toEqual([])
  })
})
