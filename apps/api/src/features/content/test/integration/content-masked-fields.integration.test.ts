// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — masked fields on the write paths, integration tier.
 * A read answers a masked field with a placeholder; no write may store that placeholder.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, MASK_PLACEHOLDER, type Branch } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const SLUG = 'masked_people'

const seed = defineSeed({
  slug: SLUG,
  label: SLUG,
  labelPlural: SLUG,
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true } as Branch,
    { id: 'br_02', alias: 'note', label: 'Note', type: 'text', policies: { visibility: 'masked' } } as Branch,
  ],
})

describe('content slice — masked fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let entryId: string

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [seed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    const created = await admin.post(`/api/content/${SLUG}`, { title: 'Alice', note: 'kept', slug: 'alice' })
    expect(created.status).toBe(201) // precondition
    entryId = (await created.json<{ id: string }>()).id
  })

  async function storedNote(): Promise<string | undefined> {
    const row = await harness.db.prepare(`SELECT note FROM content_${SLUG} WHERE id = ?`).bind(entryId).first<{ note: string }>()
    return row?.note
  }

  it.each([MASK_PLACEHOLDER, `${MASK_PLACEHOLDER} and more`])('an update carrying the placeholder is refused: %s', async (note) => {
    const response = await admin.put(`/api/content/${SLUG}/${entryId}`, { title: 'Alice', note })

    expect(response.status).toBe(400)
    const body = await response.json<{ errors: { field: string }[] }>()
    expect(body.errors.map((error) => error.field)).toEqual(['note'])
    expect(await storedNote()).toBe('kept')
  })

  it('a draft save carrying the placeholder is refused and stores no draft', async () => {
    const response = await admin.put(`/api/content/${SLUG}/${entryId}/draft`, { note: MASK_PLACEHOLDER })

    expect(response.status).toBe(400)
    const row = await harness.db.prepare(`SELECT COUNT(*) AS n FROM content_${SLUG}_drafts`).first<{ n: number }>()
    expect(row?.n).toBe(0)
  })

  it('an update that leaves the masked field out keeps its value', async () => {
    const response = await admin.put(`/api/content/${SLUG}/${entryId}`, { title: 'Renamed' })

    expect(response.status).toBe(200)
    expect(await storedNote()).toBe('kept')
  })
})
