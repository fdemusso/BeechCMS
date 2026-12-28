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

describe('content slice — masked fields required on update (real D1)', () => {
  const REQUIRED_SLUG = 'required_people'
  const PATH = `/api/content/${REQUIRED_SLUG}`
  const withheld = [
    { id: 'br_02', alias: 'phone', label: 'Phone', type: 'text', requiredOnUpdate: true, policies: { visibility: 'masked' } } as Branch,
    { id: 'br_03', alias: 'note', label: 'Note', type: 'text', requiredOnUpdate: true, policies: { visibility: 'hidden' } } as Branch,
    { id: 'br_04', alias: 'pin', label: 'Pin', type: 'text', requiredOnUpdate: true, policies: { classification: 'restricted' } } as Branch,
  ]
  const requiredSeed = defineSeed({
    slug: REQUIRED_SLUG,
    label: REQUIRED_SLUG,
    labelPlural: REQUIRED_SLUG,
    displayNameAlias: 'title',
    allowDrafts: true,
    branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true } as Branch, ...withheld],
  })

  let harness: TestHarness
  let admin: TestClient
  let entryId: string

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [requiredSeed],
      env: { PRIVACY_MASTER_KEY: 'test-master-key-32-chars-long!!' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    const created = await admin.post(PATH, { title: 'Alice', phone: '555', note: 'kept', pin: '1234', slug: 'alice-required', status: 'published' })
    expect(created.status).toBe(201) // precondition
    entryId = (await created.json<{ id: string }>()).id
  })

  const stored = () => harness.db
    .prepare(`SELECT title, phone, note, pin FROM content_${REQUIRED_SLUG} WHERE id = ?`)
    .bind(entryId)
    .first<{ title: string; phone: string; note: string; pin: string }>()

  it('an update that leaves them out keeps their values', async () => {
    const before = await stored()

    const response = await admin.put(`${PATH}/${entryId}`, { title: 'Renamed' })

    expect(response.status).toBe(200)
    expect(await stored()).toEqual({ ...before, title: 'Renamed' })
  })

  it('a draft that leaves them out can be published', async () => {
    const saved = await admin.put(`${PATH}/${entryId}/draft`, { title: 'Drafted' })
    expect(saved.status).toBe(200) // precondition

    const response = await admin.post(`${PATH}/${entryId}/draft/publish`)

    expect(response.status).toBe(200)
    expect((await stored())?.phone).toBe('555')
  })

  it.each([
    ['null', { phone: null }],
    ['an empty string', { note: '' }],
    ['the placeholder', { phone: MASK_PLACEHOLDER }],
  ])('an update that sends %s is refused and changes nothing', async (_label, fields) => {
    const before = await stored()

    const response = await admin.put(`${PATH}/${entryId}`, { title: 'Renamed', ...fields })

    expect(response.status).toBe(400)
    expect(await stored()).toEqual(before)
  })
})
