// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Draft slice — required fields at publish time, integration tier.
 * Saving a draft is permissive on purpose, so publishing is the only place left to refuse an incomplete entry.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const IMAGE = 'https://cdn.example.com/shoe.jpg'

describe('draft slice — required fields at publish (real D1)', () => {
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

  async function createWithDraft(status: 'draft' | 'published', draft: Record<string, unknown>): Promise<string> {
    const created = await admin.post('/api/content/posts', { title: 'Shoe', slug: 'shoe', status })
    const { id } = await created.json<{ id: string }>()
    expect((await admin.put(`/api/content/posts/${id}/draft`, draft)).status).toBe(200)
    return id
  }

  const live = async (id: string) =>
    (await admin.get(`/api/content/posts/${id}`)).json<{ status: string; data: Record<string, unknown> }>()

  const INCOMPLETE = [
    { missing: 'a group sub-field', status: 'published', draft: { cover: { image: IMAGE } }, field: 'cover.alt' },
    { missing: 'a repeater sub-field', status: 'published', draft: { gallery: [{ alt: 'Sole' }] }, field: 'gallery[0].image' },
    { missing: 'a field required on create, before the first publication', status: 'draft', draft: { title: null }, field: 'title' },
    // The column is NOT NULL: without the check this publish failed with a 500.
    { missing: 'a field required on create, which it clears', status: 'published', draft: { title: null }, field: 'title' },
  ] as const

  it.each(INCOMPLETE)('answers 400 and keeps the draft when it lacks $missing', async ({ status, draft, field }) => {
    const id = await createWithDraft(status, draft)

    const response = await admin.post(`/api/content/posts/${id}/draft/publish`)

    expect(response.status).toBe(400)
    const body = await response.json<{ type: string; errors: Array<{ field: string }> }>()
    expect(body.type).toBe('https://beechcms.dev/problems/content-validation-failed')
    expect(body.errors.map((error) => error.field)).toEqual([field])

    expect(await live(id)).toMatchObject({ status, data: { title: 'Shoe' } })
    expect((await live(id)).data.cover ?? null).toBeNull()
    expect((await admin.get(`/api/content/posts/${id}/draft`)).status).toBe(200)
  })

  it('publishes a draft that completes the required sub-fields', async () => {
    const id = await createWithDraft('published', { cover: { image: IMAGE, alt: 'Blue trail shoe' } })

    const response = await admin.post(`/api/content/posts/${id}/draft/publish`)

    expect(response.status).toBe(200)
    expect((await live(id)).data.cover).toMatchObject({ image: IMAGE, alt: 'Blue trail shoe' })
  })
})
