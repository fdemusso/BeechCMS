// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier. The slug of a submission: derived only from a public, fully visible field,
 * made unique when the server chose it, and refused as taken only when the caller chose it.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, MAX_SLUG_LENGTH } from '@beechcms/core'
import { createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const ADD_PATH = '/api/v1/public/slug_forms/add'
const PRIVACY_MASTER_KEY = 'test-master-key-32-chars-long!!'

const formSeed = defineSeed({
  slug: 'slug_forms',
  label: 'Slug Form',
  displayNameAlias: 'full_name',
  allowPublicPost: true,
  branches: [
    { id: 'br_01', alias: 'full_name', label: 'Full name', type: 'text', requiredOnCreate: true, policies: { public: true } },
    { id: 'br_02', alias: 'title', label: 'Title', type: 'text', policies: { public: true, visibility: 'masked' } },
  ],
})

describe('public slice — add slugs (real D1)', () => {
  let harness: TestHarness
  let trusted: TestClient

  async function submit(body: Record<string, unknown>): Promise<{ status: number; slug: string }> {
    const response = await trusted.post(ADD_PATH, body)
    const { slug } = await response.json<{ slug: string }>()
    return { status: response.status, slug }
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [formSeed],
      env: { PRIVACY_MASTER_KEY },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    trusted = harness.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY })
  })

  it('derives the slug from the display name, never from a field that is not fully visible', async () => {
    const created = await submit({ data: { full_name: 'John Smith', title: 'Private Matter' } })

    expect(created.status).toBe(201)
    expect(created.slug).toBe('john-smith')
  })

  it('adds a suffix when another entry already has the derived slug', async () => {
    const first = await submit({ data: { full_name: 'John Smith' } })
    expect(first.slug).toBe('john-smith') // precondition

    const second = await submit({ data: { full_name: 'John Smith' } })

    expect(second.status).toBe(201)
    expect(second.slug).toMatch(/^john-smith-[0-9a-f]{8}$/)
    const rows = await harness.db.prepare('SELECT slug FROM content_slug_forms').all<{ slug: string }>()
    expect(rows.results.map((row) => row.slug).sort()).toEqual([first.slug, second.slug].sort())
  })

  it('keeps a suffixed slug within the slug length limit', async () => {
    const name = 'n'.repeat(MAX_SLUG_LENGTH + 10)
    await submit({ data: { full_name: name } })

    const second = await submit({ data: { full_name: name } })

    expect(second.status).toBe(201)
    expect(second.slug).toHaveLength(MAX_SLUG_LENGTH)
  })

  it('answers 409 slug-conflict when the caller chose a slug that is taken and stores nothing', async () => {
    await submit({ data: { full_name: 'John Smith' } })

    const response = await trusted.post(ADD_PATH, { data: { full_name: 'Jane Doe' }, slug: 'john-smith' })

    expect(response.status).toBe(409)
    expect((await response.json<{ type: string }>()).type).toContain('slug-conflict')
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_slug_forms').first<{ n: number }>()
    expect(row?.n).toBe(1)
  })
})
