// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Draft slice — publish-failure integration tier. A publish the database refuses must leave the live
 * entry and the draft as they were, so the corrected draft can still be published.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const labels = defineSeed({
  slug: 'pf_labels', label: 'Label', displayNameAlias: 'title',
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true }],
})

const parts = defineSeed({
  slug: 'pf_parts', label: 'Part', displayNameAlias: 'title', allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'sku', label: 'SKU', type: 'text', policies: { unique: true } },
    { id: 'br_03', alias: 'labels', label: 'Labels', type: 'relation', multiple: true, targetSeed: 'pf_labels' },
  ],
})

describe('draft slice — publish failure integration (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let first: string
  let second: string
  let id: string

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [labels, parts],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    first = await create('pf_labels', { title: 'First' })
    second = await create('pf_labels', { title: 'Second' })
    await create('pf_parts', { title: 'Taken', sku: 'A-1', status: 'published' })
    id = await create('pf_parts', { title: 'Part', sku: 'B-2', status: 'published', labels: [first] })
    // A draft the unique index refuses at publish time.
    expect((await admin.put(`/api/content/pf_parts/${id}/draft`, { sku: 'A-1', labels: [second] })).status).toBe(200)
  })

  async function create(slug: string, body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(`/api/content/${slug}`, body)
    expect(created.status).toBe(201) // precondition
    return (await created.json<{ id: string }>()).id
  }

  async function liveEntry() {
    const row = await harness.db.prepare('SELECT sku, updated_at FROM content_pf_parts WHERE id = ?').bind(id).first<{ sku: string; updated_at: number }>()
    const { results } = await harness.db.prepare('SELECT target_id FROM rel_pf_parts_labels WHERE parent_id = ?').bind(id).all<{ target_id: string }>()
    return { ...row, labels: results.map((link) => link.target_id) }
  }

  it('a refused publish leaves the live entry, its version and the draft unchanged', async () => {
    const before = await liveEntry()

    const response = await admin.post(`/api/content/pf_parts/${id}/draft/publish`)

    expect(response.status).toBe(409)
    expect(await liveEntry()).toEqual(before)
    const draft = await admin.get(`/api/content/pf_parts/${id}/draft`)
    expect((await draft.json<{ data: { sku: string; labels: string[] } }>()).data).toMatchObject({ sku: 'A-1', labels: [second] })
  })

  it('the corrected draft publishes after a refused publish', async () => {
    expect((await admin.post(`/api/content/pf_parts/${id}/draft/publish`)).status).toBe(409) // precondition
    expect((await admin.put(`/api/content/pf_parts/${id}/draft`, { sku: 'C-3' })).status).toBe(200) // precondition

    const response = await admin.post(`/api/content/pf_parts/${id}/draft/publish`)

    expect(response.status).toBe(200)
    expect(await liveEntry()).toMatchObject({ sku: 'C-3', labels: [second] })
  })
})
