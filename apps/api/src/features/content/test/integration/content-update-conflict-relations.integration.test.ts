// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — update-conflict integration tier, multi-relations and kanban positions. A write
 * refused for a stale version must leave the rows outside the entry's own row untouched too.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, EntryConflictError } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { D1ContentRepository } from '../../../../shared/db/repositories/content.repository.d1'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const labels = defineSeed({
  slug: 'occ_labels', label: 'Label', displayNameAlias: 'title',
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true }],
})

const articles = defineSeed({
  slug: 'occ_articles', label: 'Article', displayNameAlias: 'title', allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'labels', label: 'Labels', type: 'relation', multiple: true, targetSeed: 'occ_labels' },
  ],
})

describe('content slice — update conflict on relations (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let first: string
  let second: string
  let id: string
  let version: number

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [labels, articles],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    first = await create('occ_labels', { title: 'First' })
    second = await create('occ_labels', { title: 'Second' })
    id = await create('occ_articles', { title: 'Article', labels: [first] })
    const read = await admin.get(`/api/content/occ_articles/${id}`)
    version = (await read.json<{ updated_at: number }>()).updated_at
  })

  async function create(slug: string, body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(`/api/content/${slug}`, body)
    expect(created.status).toBe(201) // precondition
    return (await created.json<{ id: string }>()).id
  }

  async function targets(table: string, key: string): Promise<string[]> {
    const { results } = await harness.db
      .prepare(`SELECT target_id FROM ${table} WHERE ${key} = ? ORDER BY position`)
      .bind(id)
      .all<{ target_id: string }>()
    return results.map((row) => row.target_id)
  }

  const liveTargets = () => targets('rel_occ_articles_labels', 'parent_id')
  const draftTargets = () => targets('rel_occ_articles_labels_drafts', 'entry_id')

  // unixepoch() is second-granular: the other writer's edit is forced into a later second.
  async function otherWriterSaves(table: string, key: string): Promise<void> {
    await harness.db.prepare(`UPDATE ${table} SET updated_at = updated_at + 10 WHERE ${key} = ?`).bind(id).run()
  }

  it('a PUT with a stale If-Match leaves the relations as they were', async () => {
    await otherWriterSaves('content_occ_articles', 'id')

    const response = await admin.put(`/api/content/occ_articles/${id}`, { labels: [second] }, {
      headers: { 'If-Match': String(version) },
    })

    expect(response.status).toBe(409)
    expect(await liveTargets()).toEqual([first])
  })

  it('a PUT with the current If-Match replaces the relations', async () => {
    const response = await admin.put(`/api/content/occ_articles/${id}`, { labels: [second] }, {
      headers: { 'If-Match': String(version) },
    })

    expect(response.status).toBe(200)
    expect(await liveTargets()).toEqual([second])
  })

  it('a draft save with a stale If-Match leaves the drafted relations as they were', async () => {
    expect((await admin.put(`/api/content/occ_articles/${id}/draft`, { labels: [first] })).status).toBe(200) // precondition
    const draft = await harness.db.prepare('SELECT updated_at FROM content_occ_articles_drafts WHERE entry_id = ?').bind(id).first<{ updated_at: number }>()
    await otherWriterSaves('content_occ_articles_drafts', 'entry_id')

    const response = await admin.put(`/api/content/occ_articles/${id}/draft`, { labels: [second] }, {
      headers: { 'If-Match': String(draft!.updated_at) },
    })

    expect(response.status).toBe(409)
    expect(await draftTargets()).toEqual([first])
  })

  it('a draft save with the current If-Match replaces the drafted relations', async () => {
    expect((await admin.put(`/api/content/occ_articles/${id}/draft`, { labels: [first] })).status).toBe(200) // precondition
    const draft = await harness.db.prepare('SELECT updated_at FROM content_occ_articles_drafts WHERE entry_id = ?').bind(id).first<{ updated_at: number }>()

    const response = await admin.put(`/api/content/occ_articles/${id}/draft`, { labels: [second] }, {
      headers: { 'If-Match': String(draft!.updated_at) },
    })

    expect(response.status).toBe(200)
    expect(await draftTargets()).toEqual([second])
  })

  // Regression guard: a version names a pending draft. Accepting one when there is none would bring back a
  // draft published or discarded since the caller read it, with the caller's old values.
  it('a draft save with an If-Match and no pending draft writes neither the draft nor its relations', async () => {
    const response = await admin.put(`/api/content/occ_articles/${id}/draft`, { labels: [second] }, {
      headers: { 'If-Match': String(version) },
    })

    expect(response.status).toBe(409)
    expect(await draftTargets()).toEqual([])
    expect((await admin.get(`/api/content/occ_articles/${id}/draft`)).status).toBe(404)
  })

  it('a first draft save with If-None-Match writes its relations', async () => {
    const response = await admin.put(`/api/content/occ_articles/${id}/draft`, { labels: [second] }, {
      headers: { 'If-None-Match': '*' },
    })

    expect(response.status).toBe(200)
    expect(await draftTargets()).toEqual([second])
  })

  // The kanban route reads the version itself, so no request can carry a stale one: the repository is
  // called directly, as the route calls it when another writer lands between its read and its write.
  it('a kanban move with a stale version moves neither the card nor the relations', async () => {
    await otherWriterSaves('content_occ_articles', 'id')

    const move = new D1ContentRepository(env.DB).updateWithKanbanPosition(
      articles, id, { labels: [second] }, 'a1', 'br_02', { actor: 'test', ifMatch: version },
    )

    await expect(move).rejects.toBeInstanceOf(EntryConflictError)
    expect(await liveTargets()).toEqual([first])
    const positions = await harness.db.prepare('SELECT COUNT(*) AS n FROM kanban_positions WHERE entry_id = ?').bind(id).first<{ n: number }>()
    expect(positions?.n).toBe(0)
  })

  it('a kanban move with the current version moves the card and the relations', async () => {
    const result = await new D1ContentRepository(env.DB).updateWithKanbanPosition(
      articles, id, { labels: [second] }, 'a1', 'br_02', { actor: 'test', ifMatch: version },
    )

    expect(result.success).toBe(true)
    expect(await liveTargets()).toEqual([second])
    const card = await harness.db.prepare('SELECT position FROM kanban_positions WHERE entry_id = ?').bind(id).first<{ position: string }>()
    expect(card?.position).toBe('a1')
  })
})
