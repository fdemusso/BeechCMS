// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier.
 * Covers how the public read exposes `repeater` rows, against real D1 through the full middleware chain.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, TEST_PUBLISHABLE_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

describe('public slice — integration (real D1) repeater read', () => {
  let harness: TestHarness
  let admin: TestClient
  let publicClient: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    publicClient = harness.anonymous()
  })

  it('GET returns an _id on every repeater row', async () => {
    const created = await admin.post('/api/content/posts', {
      title: 'Gallery',
      slug: 'public-gallery',
      gallery: [{ image: 'http://localhost/api/media/one.png' }, { image: 'http://localhost/api/media/two.png' }],
      status: 'published',
    })
    const { id } = await created.json<{ id: string }>()

    const response = await publicClient.get(`/api/v1/public/posts?id=${id}`, {
      headers: { 'X-API-Key': TEST_PUBLISHABLE_KEY },
    })

    expect(response.status).toBe(200)
    const body = await response.json<{ data: { gallery: Array<{ _id: string }> } }>()
    const stored = await env.DB.prepare('SELECT gallery FROM content_posts WHERE id = ?').bind(id).first<{ gallery: string }>()
    const storedIds = (JSON.parse(stored!.gallery) as Array<{ _id: string }>).map((row) => row._id)
    expect(body.data.gallery.map((row) => row._id)).toEqual(storedIds)
    expect(new Set(storedIds).size).toBe(2)
  })
})
