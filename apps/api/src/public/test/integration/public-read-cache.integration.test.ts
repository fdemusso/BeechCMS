// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — read cache integration tier. A write must be visible to the very next public read, from the
 * edge cache's point of view too. Real D1 and the real Cache API (Miniflare); the reads run with an
 * ExecutionContext, without which the app skips the edge cache.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CollectingExecutionContext, createTestHarness, TEST_PUBLISHABLE_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'
import { __resetRevisionTriggers } from '../../../shared/services/cache/revision-triggers'

type PublicList = { data: Array<{ title: string }> }

type WritePath = {
  name: string
  /** Runs before the cache is primed, so the primed read already reflects it. */
  arrange?: (id: string) => Promise<unknown>
  write: (id: string) => Promise<Response>
  /** Titles the list shows after the write. Omitted when the write does not change what a list shows. */
  titlesAfter?: string[]
}

describe('public slice — read cache (real D1, real Cache API)', () => {
  let harness: TestHarness
  let admin: TestClient
  let reader: TestClient
  let executionCtx: CollectingExecutionContext

  async function read(path: string, headers: Record<string, string> = {}): Promise<Response> {
    const response = await reader.request(path, { headers })
    // The cache is filled inside waitUntil: the next read must find it.
    await executionCtx.settle()
    return response
  }

  async function titlesOf(response: Response): Promise<string[]> {
    return (await response.json<PublicList>()).data.map((entry) => entry.title).sort()
  }

  async function createPost(title: string, extra: Record<string, unknown> = {}): Promise<string> {
    const response = await admin.post('/api/content/posts', { title, status: 'published', ...extra })
    expect(response.status).toBe(201)
    return (await response.json<{ id: string }>()).id
  }

  async function revisionOf(scope: string): Promise<number> {
    const row = await harness.db.prepare('SELECT revision FROM content_revisions WHERE scope = ?').bind(scope).first<{ revision: number }>()
    return row?.revision ?? 0
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    __resetRevisionTriggers()
    harness = await createTestHarness({
      db: env.DB,
      // Erasing an entry writes the deletion ledger, which needs the simulated R2 bucket.
      env: { MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    executionCtx = new CollectingExecutionContext()
    reader = harness.anonymous().withHeaders({ 'X-API-Key': TEST_PUBLISHABLE_KEY }).withExecutionContext(executionCtx)
  })

  describe('GET /api/v1/public/:seed', () => {
    it('a second identical read is a hit with the same ETag and the same body', async () => {
      await createPost('Cached post')
      const first = await read('/api/v1/public/posts')

      const second = await read('/api/v1/public/posts')

      expect(first.headers.get('X-Beech-Cache')).toBe('MISS')
      expect(second.headers.get('X-Beech-Cache')).toBe('HIT')
      expect(second.headers.get('ETag')).toBe(first.headers.get('ETag'))
      expect(await titlesOf(second)).toEqual(['Cached post'])
    })

    it('tells the client to revalidate instead of reusing the read for a fixed window', async () => {
      await createPost('Revalidated post')

      const response = await read('/api/v1/public/posts')

      expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
    })

    const writePaths: WritePath[] = [
      { name: 'creating an entry', write: () => admin.post('/api/content/posts', { title: 'Second', status: 'published' }), titlesAfter: ['Original', 'Second'] },
      { name: 'updating an entry', write: (id) => admin.put(`/api/content/posts/${id}`, { title: 'Changed', status: 'published' }), titlesAfter: ['Changed'] },
      { name: 'trashing an entry', write: (id) => admin.delete(`/api/content/posts/${id}`), titlesAfter: [] },
      { name: 'restoring a trashed entry', arrange: (id) => admin.delete(`/api/content/posts/${id}`), write: (id) => admin.post(`/api/content/posts/${id}/restore`), titlesAfter: ['Original'] },
      { name: 'erasing a trashed entry for good', arrange: (id) => admin.delete(`/api/content/posts/${id}`), write: (id) => admin.delete(`/api/content/posts/${id}?purge=true`), titlesAfter: [] },
      { name: 'a bulk update', write: (id) => admin.patch('/api/content/posts/bulk', { ids: [id], fields: { title: 'Bulk' } }), titlesAfter: ['Bulk'] },
      {
        name: 'publishing a draft',
        arrange: (id) => admin.put(`/api/content/posts/${id}/draft`, { title: 'From draft' }),
        write: (id) => admin.post(`/api/content/posts/${id}/draft/publish`),
        titlesAfter: ['From draft'],
      },
      {
        name: 'changing a multi relation (junction table only)',
        arrange: async () => createPost('Related'),
        write: async (id) => {
          const target = await harness.db.prepare("SELECT id FROM content_posts WHERE title = 'Related'").first<{ id: string }>()
          return admin.put(`/api/content/posts/${id}`, { title: 'Original', status: 'published', related_posts: [target?.id] })
        },
        titlesAfter: ['Original', 'Related'],
      },
    ]

    it.each(writePaths)('$name moves the read to a new revision, so the next read is a miss that shows the new state', async ({ arrange, write, titlesAfter }) => {
      const id = await createPost('Original')
      await arrange?.(id)
      const primed = await read('/api/v1/public/posts')
      expect((await write(id)).ok).toBe(true)

      const response = await read('/api/v1/public/posts')

      if (titlesAfter) expect(await titlesOf(response)).toEqual(titlesAfter)
      expect(response.headers.get('X-Beech-Cache')).toBe('MISS')
      expect(response.headers.get('ETag')).not.toBe(primed.headers.get('ETag'))
    })

    it('a write to a seed no relation reaches leaves the read of another seed on the same revision', async () => {
      await admin.post('/api/content/categories', { name: 'Tech', status: 'published' })
      const primed = await read('/api/v1/public/categories')
      expect((await admin.post('/api/content/authors', { name: 'Ada' })).status).toBe(201)

      const response = await read('/api/v1/public/categories')

      expect(response.headers.get('X-Beech-Cache')).toBe('HIT')
      expect(response.headers.get('ETag')).toBe(primed.headers.get('ETag'))
    })

    it('a change to a related seed reaches a read that includes it', async () => {
      const category = await admin.post('/api/content/categories', { name: 'Tech', status: 'published' })
      const categoryId = (await category.json<{ id: string }>()).id
      const postId = await createPost('Linked', { category_id: categoryId })
      const path = `/api/v1/public/posts?id=${postId}&include=category_id`
      await read(path)
      expect((await admin.put(`/api/content/categories/${categoryId}`, { name: 'Renamed', status: 'published' })).ok).toBe(true)

      const response = await read(path)

      const body = await response.json<{ data: { _includes: { category_id: { name: string } } } }>()
      expect(body.data._includes.category_id.name).toBe('Renamed')
      expect(response.headers.get('X-Beech-Cache')).toBe('MISS')
    })

    it('a conditional read with the current ETag is answered 304 with no body', async () => {
      await createPost('Conditional')
      const primed = await read('/api/v1/public/posts')

      const response = await read('/api/v1/public/posts', { 'If-None-Match': primed.headers.get('ETag') ?? '' })

      expect(response.status).toBe(304)
      expect(response.headers.get('X-Beech-Cache')).toBe('REVALIDATED')
      expect(await response.text()).toBe('')
    })

    it('a conditional read with the ETag from before a write gets the new body, not a 304', async () => {
      const id = await createPost('Before')
      const primed = await read('/api/v1/public/posts')
      expect((await admin.put(`/api/content/posts/${id}`, { title: 'After', status: 'published' })).ok).toBe(true)

      const response = await read('/api/v1/public/posts', { 'If-None-Match': primed.headers.get('ETag') ?? '' })

      expect(response.status).toBe(200)
      expect(await titlesOf(response)).toEqual(['After'])
    })

    it('a request without the API key is still refused after a keyed request filled the cache', async () => {
      await createPost('Keyed')
      await read('/api/v1/public/posts')

      const response = await read('/api/v1/public/posts', { 'X-API-Key': '' })

      expect(response.status).toBe(401)
    })
  })

  describe('revision triggers', () => {
    it('a write through the repository bumps the seed revision in the same transaction', async () => {
      const before = await revisionOf('seed:posts')

      await createPost('Counted')

      expect(await revisionOf('seed:posts')).toBeGreaterThan(before)
    })

    it('a change to the site settings bumps the settings revision', async () => {
      const before = await revisionOf('site-settings')

      await harness.db.prepare("INSERT INTO site_settings (key, value) VALUES ('siteTitle', 'Renamed') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run()

      expect(await revisionOf('site-settings')).toBeGreaterThan(before)
    })

    it('a seed created before the cache existed gets its triggers on the first request, and is served normally from then on', async () => {
      await createPost('Legacy')
      const triggerNames = ['rev_content_posts_insert', 'rev_content_posts_update', 'rev_content_posts_delete']
      for (const name of triggerNames) await harness.db.prepare(`DROP TRIGGER IF EXISTS ${name}`).run()
      await harness.db.prepare("DELETE FROM content_revisions WHERE scope LIKE '@triggers:%'").run()
      __resetSeedRegistryCache()
      __resetRevisionTriggers()

      const response = await read('/api/v1/public/posts')

      expect(response.headers.get('X-Beech-Cache')).toBe('MISS')
      const installed = await harness.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'rev_content_posts_%' ORDER BY name")
        .all<{ name: string }>()
      expect(installed.results.map((row) => row.name)).toEqual([...triggerNames].sort())
    })
  })
})
