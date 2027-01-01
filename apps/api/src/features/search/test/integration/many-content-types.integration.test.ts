// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Search and draft slices — integration tier. Covers the two queries that read every content type at once
 * on a schema with many of them: D1 joins at most five SELECTs per statement and binds at most 100 parameters.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const manySeeds = Array.from({ length: 60 }, (_, index) => defineSeed({
  slug: `wide_${String(index).padStart(2, '0')}`,
  label: `Wide ${index}`,
  labelPlural: `Wides ${index}`,
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true }],
}))

describe.each([6, 60])('search and drafts — a schema with %i content types (real D1)', (typeCount) => {
  const seeds = manySeeds.slice(0, typeCount)
  const filledSlugs = [0, 3, 4, typeCount - 1].map((index) => seeds[index].slug)
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    const harness = await createTestHarness({
      db: env.DB,
      seeds,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    for (const slug of filledSlugs) {
      const created = await admin.post(`/api/content/${slug}`, { title: `Needle ${slug}`, slug, status: 'draft' })
      expect(created.status).toBe(201)
    }
  })

  it('searches every type, page after page, with a status filter', async () => {
    const found: string[] = []
    let cursor: string | null = null
    do {
      const query = new URLSearchParams({ q: 'Needle', status: 'draft', limit: '3', ...(cursor ? { cursor } : {}) })
      const response = await admin.get(`/api/search?${query}`)
      expect(response.status, await response.clone().text()).toBe(200)
      const body: { items: Array<{ schema_slug: string }>; total: number; nextCursor: string | null } = await response.json()
      expect(body.total).toBe(filledSlugs.length)
      found.push(...body.items.map((item) => item.schema_slug))
      cursor = body.nextCursor
    } while (cursor && found.length < 10)

    expect(found.sort()).toEqual(filledSlugs)
  })

  it('lists the pending drafts of every type with their labels', async () => {
    const response = await admin.get('/api/content/drafts')

    expect(response.status, await response.clone().text()).toBe(200)
    const body = await response.json<Array<{ seedSlug: string; seedLabel: string }>>()
    expect(body.map((draft) => [draft.seedSlug, draft.seedLabel]).sort()).toEqual(
      filledSlugs.map((slug) => [slug, `Wides ${Number(slug.slice(5))}`]),
    )
  })
})
