// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — empty relation and number fields, integration tier (real D1).
 * Covers what the entry editor sends for a field left empty (`""`) on create, update and draft save and publish,
 * and that a required relation still refuses it.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { CANONICAL_SEEDS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const ownedSeed = defineSeed({
  slug: 'er_vehicles',
  label: 'Vehicle',
  labelPlural: 'Vehicles',
  displayNameAlias: 'plate',
  branches: [
    { id: 'br_01', alias: 'plate', label: 'Plate', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'owner', label: 'Owner', type: 'relation', targetSeed: 'authors', onDelete: 'RESTRICT', requiredOnCreate: true },
  ],
})

interface PostRow {
  author_id: string | null
  view_count: number | null
}

describe('content slice — empty relation and number fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [...CANONICAL_SEEDS, ownedSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  async function createEntry(slug: string, body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(`/api/content/${slug}`, body)
    expect(created.status).toBe(201)
    return (await created.json<{ id: string }>()).id
  }

  async function postRow(id: string): Promise<PostRow | null> {
    return env.DB.prepare('SELECT author_id, view_count FROM content_posts WHERE id = ?').bind(id).first<PostRow>()
  }

  async function filledPost(): Promise<{ id: string; authorId: string }> {
    const authorId = await createEntry('authors', { name: 'Ada' })
    const id = await createEntry('posts', { title: 'Filled', author_id: authorId, view_count: 3 })
    return { id, authorId }
  }

  it('POST with an optional relation and number sent as "" stores both as NULL', async () => {
    const id = await createEntry('posts', { title: 'Empty', author_id: '', view_count: '', related_posts: [] })

    expect(await postRow(id)).toEqual({ author_id: null, view_count: null })
  })

  it('PUT with "" clears a filled relation and number', async () => {
    const { id } = await filledPost()

    const response = await admin.put(`/api/content/posts/${id}`, { author_id: '', view_count: '' })

    expect(response.status).toBe(200)
    expect(await postRow(id)).toEqual({ author_id: null, view_count: null })
  })

  it('a draft saved with "" keeps the live values until publish, which clears them', async () => {
    const { id, authorId } = await filledPost()

    const saved = await admin.put(`/api/content/posts/${id}/draft`, { author_id: '', view_count: '' })

    expect(saved.status).toBe(200)
    expect(await postRow(id)).toEqual({ author_id: authorId, view_count: 3 })

    const published = await admin.post(`/api/content/posts/${id}/draft/publish`, {})

    expect(published.status).toBe(200)
    expect(await postRow(id)).toEqual({ author_id: null, view_count: null })
  })

  it('POST with a required relation sent as "" answers 400 saying the field cannot be empty', async () => {
    const response = await admin.post('/api/content/er_vehicles', { plate: 'AB123CD', owner: '' })

    expect(response.status).toBe(400)
    const body = await response.json<{ type: string; errors: Array<{ field: string; message: string }> }>()
    expect(body.type).toContain('content-validation-failed')
    expect(body.errors).toContainEqual(
      expect.objectContaining({ field: 'owner', message: "Field 'owner' cannot be empty for create" }),
    )
  })
})
