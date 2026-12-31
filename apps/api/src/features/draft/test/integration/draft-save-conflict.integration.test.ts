// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Draft slice — concurrent saves, integration tier.
 * Covers the draft version handed out by GET/PUT /api/content/:slug/:id/draft and the guards a PUT
 * takes (`If-Match`, `If-None-Match: *`) against real D1 through the full middleware chain.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const CONFLICT = 'https://beechcms.dev/problems/draft-save-conflict'

describe('draft slice — concurrent saves (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let id: string
  let path: string

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    const created = await admin.post('/api/content/posts', { title: 'Live', slug: 'concurrent-draft', status: 'published' })
    id = (await created.json<{ id: string }>()).id
    path = `/api/content/posts/${id}/draft`
  })

  async function save(body: Record<string, unknown>, headers?: Record<string, string>): Promise<{ updated_at: number }> {
    const response = await admin.put(path, body, { headers })
    expect(response.status).toBe(200) // precondition
    return response.json<{ updated_at: number }>()
  }

  async function read(): Promise<{ data: Record<string, unknown>; updated_at: number }> {
    return (await admin.get(path)).json<{ data: Record<string, unknown>; updated_at: number }>()
  }

  it('the read and the save answer the version the draft row holds', async () => {
    const saved = await save({ title: 'First' })

    const draft = await read()

    const row = await harness.db.prepare('SELECT updated_at FROM content_posts_drafts WHERE entry_id = ?').bind(id).first<{ updated_at: number }>()
    expect(saved.updated_at).toBe(row?.updated_at)
    expect(draft).toMatchObject({ data: { title: 'First' }, updated_at: row?.updated_at })
  })

  it("a second save with the version both editors opened answers 409 and keeps the first editor's draft", async () => {
    await save({ title: 'Opened' })
    const { updated_at: opened } = await read()
    // No pause: both saves may land in the second the draft was created in.
    await save({ title: 'From A' }, { 'If-Match': String(opened) })

    const response = await admin.put(path, { title: 'From B' }, { headers: { 'If-Match': String(opened) } })

    expect(response.status).toBe(409)
    expect((await response.json<{ type: string }>()).type).toBe(CONFLICT)
    expect((await read()).data.title).toBe('From A')
  })

  it('every overwrite answers a greater version, within one second too', async () => {
    const first = await save({ title: 'One' })
    const second = await save({ title: 'Two' })

    const third = await save({ title: 'Three' }, { 'If-Match': String(second.updated_at) })

    expect(second.updated_at).toBeGreaterThan(first.updated_at)
    expect(third.updated_at).toBeGreaterThan(second.updated_at)
  })

  it('two editors creating the first draft at once get one 200 and one 409', async () => {
    const headers = { 'If-None-Match': '*' }

    const responses = await Promise.all([
      admin.put(path, { title: 'From A' }, { headers }),
      admin.put(path, { title: 'From B' }, { headers }),
    ])

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
    const winner = responses[0].status === 200 ? 'From A' : 'From B'
    expect((await read()).data.title).toBe(winner)
  })

  it('a refused first save leaves the drafted relations of the winner as they were', async () => {
    const other = await admin.post('/api/content/posts', { title: 'Related', slug: 'related-post' })
    const { id: related } = await other.json<{ id: string }>()
    await save({ related_posts: [related] }, { 'If-None-Match': '*' })

    const response = await admin.put(path, { related_posts: [] }, { headers: { 'If-None-Match': '*' } })

    expect(response.status).toBe(409)
    expect((await read()).data.related_posts).toEqual([related])
  })

  it('a save carrying the version of a draft published meanwhile answers 409 and writes no draft', async () => {
    await save({ title: 'Opened' })
    const { updated_at: opened } = await save({ title: 'Opened again' })
    expect((await admin.post(`${path}/publish`)).status).toBe(200) // precondition

    const response = await admin.put(path, { title: 'Stale' }, { headers: { 'If-Match': String(opened) } })

    expect(response.status).toBe(409)
    expect((await response.json<{ type: string }>()).type).toBe(CONFLICT)
    expect((await admin.get(path)).status).toBe(404)
  })
})
