// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Stats slice — media endpoints, integration tier.
 * Covers the media-library and unused-media reports against a tracked-upload count
 * larger than any single repository scan, through real D1.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

interface MediaItem {
  key: string
  size_bytes: number
  mime_type: string
  url: string
}

// One more than the old fixed scan window, so the oldest upload sits outside it.
const TRACKED_UPLOADS = 1001
const INSERT_CHUNK = 100
const OLDEST_KEY = 'media/file-0.png'
// created_at is index + 1 and the report sorts newest first.
const NEWEST_KEY = `media/file-${TRACKED_UPLOADS - 1}.png`
// Mirror DEFAULT_LIMIT and MAX_LIMIT in stats.handler.ts, which are the public paging contract.
const DEFAULT_PAGE_SIZE = 12
const MAX_PAGE_SIZE = 100
const TRACKED_SIZE_BYTES = 10

describe('stats slice — media endpoints (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  async function referenceFromDraft(key: string): Promise<void> {
    const created = await admin.post('/api/content/posts', { title: 'Draft owner' })
    if (created.status !== 201) throw new Error(`content create returned ${created.status}: ${await created.text()}`)
    const { id } = await created.json<{ id: string }>()
    const draft = await admin.put(`/api/content/posts/${id}/draft`, { image: `http://localhost/api/media/${key}` })
    if (draft.status !== 200) throw new Error(`draft save returned ${draft.status}: ${await draft.text()}`)
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: authProviders => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await harness.db.prepare('DELETE FROM media_objects').run()
    for (let chunkStart = 0; chunkStart < TRACKED_UPLOADS; chunkStart += INSERT_CHUNK) {
      const chunkEnd = Math.min(chunkStart + INSERT_CHUNK, TRACKED_UPLOADS)
      await harness.db.batch(Array.from({ length: chunkEnd - chunkStart }, (_, offset) => {
        const index = chunkStart + offset
        return harness.db.prepare(
          'INSERT INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).bind(`media/file-${index}.png`, `file-${index}.png`, 'image/png', TRACKED_SIZE_BYTES, CANONICAL_USERS.admin.id, index + 1)
      }))
    }
  })

  describe('GET /api/content/stats/media-library', () => {
    it('reports every tracked upload in the total and serves the oldest one past offset 1000', async () => {
      const response = await admin.get('/api/content/stats/media-library?offset=1000&limit=12')

      expect(response.status).toBe(200)
      const body = await response.json<{ items: MediaItem[]; total: number }>()
      expect(body.total).toBe(TRACKED_UPLOADS)
      expect(body.items.map(item => item.key)).toEqual([OLDEST_KEY])
      const persisted = await harness.db.prepare('SELECT COUNT(*) AS total FROM media_objects').first<{ total: number }>()
      expect(persisted?.total).toBe(TRACKED_UPLOADS)
    })

    it('keeps the tracked metadata of a referenced upload outside the first 1000 rows', async () => {
      await referenceFromDraft(OLDEST_KEY)

      const response = await admin.get('/api/content/stats/media-library?offset=1000&limit=12')

      expect(response.status).toBe(200)
      const body = await response.json<{ items: MediaItem[]; total: number }>()
      // A reconstructed entry would carry size 0 and a MIME guessed from the extension.
      expect(body.total).toBe(TRACKED_UPLOADS)
      expect(body.items).toHaveLength(1)
      expect(body.items[0]).toMatchObject({ key: OLDEST_KEY, size_bytes: TRACKED_SIZE_BYTES, mime_type: 'image/png' })
    })
  })

  describe('GET /api/content/stats/media-library pagination parameters', () => {
    // parseInt yields NaN for non-numeric input and Math.min/Array.slice then return an empty or
    // truncated page instead of falling back, so each malformed value must serve the default first page.
    it('serves the default first page for a non-numeric, negative or zero limit and a non-numeric or negative offset', async () => {
      const malformedQueries = ['limit=abc', 'limit=-5', 'limit=0', 'offset=abc', 'offset=-3']

      const observed: Record<string, { status: number; count: number; firstKey: string | undefined }> = {}
      for (const query of malformedQueries) {
        const response = await admin.get(`/api/content/stats/media-library?${query}`)
        const body = await response.json<{ items: MediaItem[]; total: number }>()
        observed[query] = { status: response.status, count: body.items.length, firstKey: body.items[0]?.key }
      }

      const defaultFirstPage = { status: 200, count: DEFAULT_PAGE_SIZE, firstKey: NEWEST_KEY }
      expect(observed).toEqual(Object.fromEntries(malformedQueries.map(query => [query, defaultFirstPage])))
    })

    it('clamps a limit above the maximum page size', async () => {
      const response = await admin.get('/api/content/stats/media-library?limit=500')

      expect(response.status).toBe(200)
      const body = await response.json<{ items: MediaItem[]; total: number }>()
      expect(body.items).toHaveLength(MAX_PAGE_SIZE)
      expect(body.total).toBe(TRACKED_UPLOADS)
    })
  })

  describe('GET /api/content/stats/unused-media', () => {
    it('lists the unreferenced upload beyond the first 1000 tracked rows', async () => {
      const response = await admin.get('/api/content/stats/unused-media')

      expect(response.status).toBe(200)
      const body = await response.json<{ items: MediaItem[] }>()
      expect(body.items).toHaveLength(TRACKED_UPLOADS)
      expect(body.items.map(item => item.key)).toContain(OLDEST_KEY)
    })

    // The widget renders each item as <img src={url}>; without it every unused upload is a broken image.
    it('gives every unreferenced upload the url it is served from', async () => {
      const response = await admin.get('/api/content/stats/unused-media')

      const body = await response.json<{ items: MediaItem[] }>()
      const oldest = body.items.find(item => item.key === OLDEST_KEY)
      expect(oldest?.url).toMatch(/^https?:\/\/[^/]+\/api\/media\//)
      const served = new URL(oldest?.url ?? '')
      expect(served.pathname).toBe(`/api/media/${encodeURIComponent(OLDEST_KEY)}`)
      // An unused file is private: the authenticated API hands it out with a read grant.
      expect(served.searchParams.get('exp')).toMatch(/^\d+$/)
      expect(served.searchParams.get('sig')).toMatch(/^[\w-]{43}$/)
    })
  })
})
