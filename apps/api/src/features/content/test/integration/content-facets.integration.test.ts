// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. GET /api/content/:slug/facets against real D1: which statuses
 * and tag values are listed, for which rows, and in which order.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const items = defineSeed({
  slug: 'facet_items', label: 'Item', displayNameAlias: 'title', allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'topics', label: 'Topics', type: 'tags' },
    { id: 'br_03', alias: 'colors', label: 'Colors', type: 'tags' },
    { id: 'br_04', alias: 'unused', label: 'Unused', type: 'tags' },
  ],
})

const staged = defineSeed({
  slug: 'facet_staged', label: 'Staged', displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'stage', label: 'Stage', type: 'tags', multiple: false, options: [{ value: 'open', color: '#3b82f6' }] },
  ],
})

const plain = defineSeed({
  slug: 'facet_plain', label: 'Plain', displayNameAlias: 'title',
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true }],
})

const sealed = defineSeed({
  slug: 'facet_sealed', label: 'Sealed', displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'topics', label: 'Topics', type: 'tags' },
    { id: 'br_03', alias: 'secrets', label: 'Secrets', type: 'tags', policies: { classification: 'confidential' } },
    { id: 'br_04', alias: 'codes', label: 'Codes', type: 'tags', policies: { classification: 'restricted' } },
    // The alias json_each gives to the column holding each element.
    { id: 'br_05', alias: 'value', label: 'Value', type: 'number' },
  ],
})

interface Facets {
  statuses: string[]
  tagsByColumnId: Record<string, string[]>
}

describe('content slice — facets (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [items, staged, plain, sealed],
      env: { PRIVACY_MASTER_KEY: 'integration-facets-master-key' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  async function createItem(body: Record<string, unknown>): Promise<string> {
    const created = await admin.post('/api/content/facet_items', body)
    expect(created.status).toBe(201) // precondition
    return (await created.json<{ id: string }>()).id
  }

  it('lists no status and an empty list per tags field for an empty content type', async () => {
    const response = await admin.get('/api/content/facet_items/facets')

    expect(response.status).toBe(200)
    const body = await response.json<Facets>()
    expect(body).toEqual({ statuses: [], tagsByColumnId: { topics: [], colors: [], unused: [] } })
  })

  it('lists each tags field with its own distinct values in first-seen order', async () => {
    await createItem({ title: 'One', status: 'published', topics: ['zeta', 'alpha'], colors: ['red'] })
    await createItem({ title: 'Two', status: 'draft', topics: ['alpha', 'mid'], colors: [] })
    await createItem({ title: 'Three', status: 'published', colors: ['blue', 'red'] })

    const response = await admin.get('/api/content/facet_items/facets')

    expect(response.status).toBe(200)
    const body = await response.json<Facets>()
    expect(body).toEqual({
      statuses: ['draft', 'published'],
      tagsByColumnId: { topics: ['zeta', 'alpha', 'mid'], colors: ['red', 'blue'], unused: [] },
    })
  })

  it('leaves out the status and tags of a trashed entry', async () => {
    await createItem({ title: 'Kept', status: 'published', topics: ['kept'] })
    const trashed = await createItem({ title: 'Gone', status: 'draft', topics: ['gone'], colors: ['gone'] })
    expect((await admin.delete(`/api/content/facet_items/${trashed}`)).status).toBe(200) // precondition

    const response = await admin.get('/api/content/facet_items/facets')

    expect(response.status).toBe(200)
    const body = await response.json<Facets>()
    expect(body).toEqual({ statuses: ['published'], tagsByColumnId: { topics: ['kept'], colors: [], unused: [] } })
  })

  it('ignores the values of a pending draft', async () => {
    const id = await createItem({ title: 'Live', status: 'published', topics: ['live'] })
    expect((await admin.put(`/api/content/facet_items/${id}/draft`, { topics: ['pending'] })).status).toBe(200) // precondition

    const response = await admin.get('/api/content/facet_items/facets')

    expect(response.status).toBe(200)
    const body = await response.json<Facets>()
    expect(body.tagsByColumnId.topics).toEqual(['live'])
  })

  it('returns more than 100 distinct values without truncating them', async () => {
    const values = Array.from({ length: 130 }, (_, i) => `tag-${i}`)
    for (let start = 0; start < values.length; start += 10) {
      await createItem({ title: `Batch ${start}`, topics: values.slice(start, start + 10) })
    }

    const response = await admin.get('/api/content/facet_items/facets')

    expect(response.status).toBe(200)
    const body = await response.json<Facets>()
    expect(body.tagsByColumnId.topics).toEqual(values)
  })

  it('lists the value of a single-choice tags field', async () => {
    const created = await admin.post('/api/content/facet_staged', { title: 'A', stage: ['open'] })
    expect(created.status).toBe(201) // precondition

    const response = await admin.get('/api/content/facet_staged/facets')

    expect(response.status).toBe(200)
    const body = await response.json<Facets>()
    expect(body.tagsByColumnId).toEqual({ stage: ['open'] })
  })

  it('lists the plain tags of a content type that also protects tags and has a field named value', async () => {
    const created = await admin.post('/api/content/facet_sealed', {
      title: 'A', status: 'published', topics: ['news'], secrets: ['inside'], codes: ['x1'], value: 7,
    })
    expect(created.status).toBe(201) // precondition

    const response = await admin.get('/api/content/facet_sealed/facets')

    expect(response.status).toBe(200)
    const body = await response.json<Facets>()
    // A stored value that is encrypted or hashed has no readable elements to list. The hashed field is
    // also concealed, so the route does not name it at all.
    expect(body).toEqual({ statuses: ['published'], tagsByColumnId: { topics: ['news'], secrets: [] } })
  })

  it('answers with statuses only for a content type without tags fields', async () => {
    expect((await admin.post('/api/content/facet_plain', { title: 'A', status: 'published' })).status).toBe(201) // precondition

    const response = await admin.get('/api/content/facet_plain/facets')

    expect(response.status).toBe(200)
    const body = await response.json<Facets>()
    expect(body).toEqual({ statuses: ['published'], tagsByColumnId: {} })
  })
})
