// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Draft slice — publish-conflict integration tier.
 * Covers POST /api/content/:slug/:id/draft/publish against real D1 through the full middleware
 * chain: the 409 on a stale draft, the happy path, and the legacy NULL-snapshot escape hatch.
 * The repository's SQL shape is unit tested in
 * apps/api/src/shared/db/repositories/content.repository.d1.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, UUID_V4_PATTERN, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { D1ContentRepository } from '../../../../shared/db/repositories/content.repository.d1'
import { D1SeedRepository } from '../../../../shared/db/repositories/seed.repository.d1'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

describe('draft slice — publish conflict integration (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  it('publishing a draft whose live entry was edited in the meantime answers 409 draft-publish-conflict', async () => {
    const created = await admin.post('/api/content/posts', {
      title: 'Original',
      slug: 'draft-conflict-1',
      status: 'published',
    })
    const { id } = await created.json<{ id: string }>()
    await admin.put(`/api/content/posts/${id}/draft`, { title: 'Draft title' })
    // unixepoch() is second-granular. Going through the PUT route for the "other writer" edit
    // could land in the same second as the draft's snapshot and never trigger the race this
    // test proves — sleeping is forbidden, so the later write is forced directly.
    await harness.db
      .prepare(`UPDATE content_posts SET title = ?, updated_at = updated_at + 10 WHERE id = ?`)
      .bind('Other writer title', id)
      .run()

    const response = await admin.post(`/api/content/posts/${id}/draft/publish`)

    expect(response.status).toBe(409)
    const body = await response.json<{ type: string; status: number }>()
    expect(body.type).toBe('https://beechcms.dev/problems/draft-publish-conflict')

    const live = await admin.get(`/api/content/posts/${id}`)
    const liveBody = await live.json<{ data: { title: string } }>()
    expect(liveBody.data.title).toBe('Other writer title')
    expect((await admin.get(`/api/content/posts/${id}/draft`)).status).toBe(200)
  })

  it('publishing an untouched draft promotes it and removes the draft row', async () => {
    const created = await admin.post('/api/content/posts', {
      title: 'Original',
      slug: 'draft-conflict-2',
      status: 'published',
    })
    const { id } = await created.json<{ id: string }>()
    await admin.put(`/api/content/posts/${id}/draft`, { title: 'Promoted title' })

    const response = await admin.post(`/api/content/posts/${id}/draft/publish`)

    expect(response.status).toBe(200)
    const live = await admin.get(`/api/content/posts/${id}`)
    const liveBody = await live.json<{ data: { title: string }; id: string }>()
    expect(liveBody.id).toMatch(UUID_V4_PATTERN)
    expect(liveBody.data.title).toBe('Promoted title')
    expect((await admin.get(`/api/content/posts/${id}/draft`)).status).toBe(404)
  })

  it('a draft whose live_snapshot_at is null publishes without a conflict check', async () => {
    const created = await admin.post('/api/content/posts', {
      title: 'Original',
      slug: 'draft-conflict-3',
      status: 'published',
    })
    const { id } = await created.json<{ id: string }>()
    await admin.put(`/api/content/posts/${id}/draft`, { title: 'Legacy draft title' })
    // Simulates a draft written before this column existed: legacy rows carry NULL and the
    // claim's `? IS NULL` branch must let them publish unconditionally.
    await harness.db
      .prepare(`UPDATE content_posts_drafts SET live_snapshot_at = NULL WHERE entry_id = ?`)
      .bind(id)
      .run()
    await harness.db
      .prepare(`UPDATE content_posts SET updated_at = updated_at + 10 WHERE id = ?`)
      .bind(id)
      .run()

    const response = await admin.post(`/api/content/posts/${id}/draft/publish`)

    expect(response.status).toBe(200)
    const live = await admin.get(`/api/content/posts/${id}`)
    const liveBody = await live.json<{ data: { title: string } }>()
    expect(liveBody.data.title).toBe('Legacy draft title')
  })

  it('an entry created directly in draft status publishes without a conflict check', async () => {
    const created = await admin.post('/api/content/posts', {
      title: 'Born as draft',
      slug: 'draft-conflict-4',
    })
    const { id } = await created.json<{ id: string }>()

    const response = await admin.post(`/api/content/posts/${id}/draft/publish`)

    expect(response.status).toBe(200)
    const live = await admin.get(`/api/content/posts/${id}`)
    const liveBody = await live.json<{ status: string }>()
    expect(liveBody.status).toBe('published')
  })

  describe('a write that lands while the draft is being published', () => {
    async function createEntry(status: 'draft' | 'published'): Promise<string> {
      const created = await admin.post('/api/content/posts', { title: 'Original', status })
      return (await created.json<{ id: string }>()).id
    }

    /** Publishes with a check that lets `write` land between the read and the write of the publish. */
    async function publishAround(id: string, write: () => Promise<unknown>): Promise<unknown> {
      const seed = (await new D1SeedRepository(env.DB).listActive()).find((candidate) => candidate.slug === 'posts')!
      return new D1ContentRepository(env.DB)
        .publishDraft(seed, id, { check: async () => { await write() } })
        .then(() => null, (error: unknown) => error)
    }

    const title = async (path: string) => (await (await admin.get(path)).json<{ data: { title: string } }>()).data.title

    it('keeps a draft saved in between and leaves the live entry alone', async () => {
      const id = await createEntry('published')
      await admin.put(`/api/content/posts/${id}/draft`, { title: 'First save' })

      const error = await publishAround(id, () => admin.put(`/api/content/posts/${id}/draft`, { title: 'Second save' }))

      expect(error).toMatchObject({ name: 'DraftSaveConflictError' })
      expect(await title(`/api/content/posts/${id}`)).toBe('Original')
      expect(await title(`/api/content/posts/${id}/draft`)).toBe('Second save')
    })

    it('keeps a draft started in between on a never-published entry', async () => {
      const id = await createEntry('draft')

      const error = await publishAround(id, () => admin.put(`/api/content/posts/${id}/draft`, { title: 'Started' }))

      expect(error).toMatchObject({ name: 'DraftSaveConflictError' })
      expect(await title(`/api/content/posts/${id}/draft`)).toBe('Started')
    })

    it('does not publish a never-published entry edited in between', async () => {
      const id = await createEntry('draft')

      const error = await publishAround(id, () => admin.put(`/api/content/posts/${id}`, { title: 'Edited' }))

      expect(error).toMatchObject({ name: 'EntryConflictError' })
      const live = await (await admin.get(`/api/content/posts/${id}`)).json<{ status: string }>()
      expect(live.status).toBe('draft')
    })
  })

  it('publishes only the draft version named by If-Match', async () => {
    const created = await admin.post('/api/content/posts', { title: 'Original', status: 'published' })
    const { id } = await created.json<{ id: string }>()
    const saved = await admin.put(`/api/content/posts/${id}/draft`, { title: 'First save' })
    const { updated_at: version } = await saved.json<{ updated_at: number }>()
    const resaved = await admin.put(`/api/content/posts/${id}/draft`, { title: 'Second save' })
    const { updated_at: next } = await resaved.json<{ updated_at: number }>()

    const stale = await admin.withHeaders({ 'If-Match': `"${version}"` }).post(`/api/content/posts/${id}/draft/publish`)
    const current = await admin.withHeaders({ 'If-Match': `"${next}"` }).post(`/api/content/posts/${id}/draft/publish`)

    expect(stale.status).toBe(409)
    expect((await stale.json<{ type: string }>()).type).toBe('https://beechcms.dev/problems/draft-save-conflict')
    expect(current.status).toBe(200)
  })

  it('gives a new draft a version above the one of its entry, even within the same second', async () => {
    const created = await admin.post('/api/content/posts', { title: 'Original', status: 'published' })
    const { id } = await created.json<{ id: string }>()
    const live = await (await admin.get(`/api/content/posts/${id}`)).json<{ updated_at: number }>()

    const saved = await admin.put(`/api/content/posts/${id}/draft`, { title: 'Draft' })

    expect((await saved.json<{ updated_at: number }>()).updated_at).toBeGreaterThan(live.updated_at)
  })
})
