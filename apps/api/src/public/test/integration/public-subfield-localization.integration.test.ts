// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — localized sub-fields, integration tier. Covers against real D1 how reads flatten the
 * sub-fields of groups and repeater rows, and how add and edit merge them.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type Branch } from '@beechcms/core'
import { createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const policies = { public: true }
const fields: Branch[] = [
  { id: 'br_10', alias: 'label', label: 'Label', type: 'text' },
  { id: 'br_11', alias: 'alt', label: 'Alt', type: 'text', localized: true, requiredOnCreate: true, requiredOnUpdate: true },
]
const subLocSeed = defineSeed({
  slug: 'public_subloc',
  label: 'Public Sub Loc',
  displayNameAlias: 'title',
  allowPublicRead: true,
  allowPublicPost: true,
  allowPublicEdit: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', policies },
    { id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields, policies },
    { id: 'br_03', alias: 'gallery', label: 'Gallery', type: 'repeater', fields, policies },
  ],
})

const BASE = '/api/v1/public/public_subloc'
const COVER = { label: 'c', alt: { it: 'Scarpa', en: 'Shoe' } }
const GALLERY = [
  { _id: 'a', alt: { it: 'Uno', en: 'One' } },
  { _id: 'b', alt: { it: 'Due' } },
]

interface EntryBody<T> {
  data: { cover: { alt: T }; gallery: { _id: string; alt: T }[] }
}

describe('public slice — localized sub-fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let publicClient: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [subLocSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    publicClient = harness.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY })
    // site_settings is a shared key-value table the harness never resets between tests.
    await harness.db.prepare('DELETE FROM site_settings').run()
    const configured = await admin.put('/api/settings', { locales: ['it', 'en'], defaultLocale: 'it' })
    if (configured.status !== 200) throw new Error(`failed to configure locales: ${configured.status}`)
  })

  async function createPublished(): Promise<string> {
    const created = await admin.post('/api/content/public_subloc', {
      slug: 'entry', title: 'Entry', status: 'published', cover: COVER, gallery: GALLERY,
    })
    if (created.status !== 201) throw new Error(`failed to create entry: ${created.status} ${await created.text()}`)
    return (await created.json<{ id: string }>()).id
  }

  async function stored(id: string): Promise<{ cover: unknown; gallery: unknown }> {
    const row = await harness.db
      .prepare('SELECT cover, gallery FROM content_public_subloc WHERE id = ?')
      .bind(id)
      .first<{ cover: string; gallery: string }>()
    return { cover: JSON.parse(row!.cover), gallery: JSON.parse(row!.gallery) }
  }

  describe('GET /api/v1/public/:seed', () => {
    it('?lang=en returns the sub-fields as English strings and names the language', async () => {
      const id = await createPublished()

      const response = await publicClient.get(`${BASE}?id=${id}&lang=en`)

      expect(response.status).toBe(200)
      const { data } = await response.json<EntryBody<string>>()
      expect([data.cover.alt, data.gallery[0].alt]).toEqual(['Shoe', 'One'])
      expect(response.headers.get('Content-Language')).toBe('en')
    })

    it('falls back to Italian without an English translation', async () => {
      const id = await createPublished()

      const response = await publicClient.get(`${BASE}?id=${id}&lang=en`)

      expect(response.status).toBe(200)
      const { data } = await response.json<EntryBody<string>>()
      expect(data.gallery[1].alt).toBe('Due')
    })

    it('?lang=all returns the dictionaries inside group and repeater', async () => {
      const id = await createPublished()

      const response = await publicClient.get(`${BASE}?id=${id}&lang=all`)

      expect(response.status).toBe(200)
      const { data } = await response.json<EntryBody<Record<string, string>>>()
      expect(data.cover.alt).toEqual(COVER.alt)
      expect(data.gallery.map((row) => row.alt)).toEqual(GALLERY.map((row) => row.alt))
    })
  })

  describe('POST /api/v1/public/:seed/add', () => {
    it('answers with the sub-field in the negotiated language', async () => {
      const response = await publicClient.post(`${BASE}/add?lang=en`, { title: 'New', cover: COVER })

      expect(response.status).toBe(201)
      const { id, data } = await response.json<{ id: string; data: { cover: { alt: string } } }>()
      expect(data.cover.alt).toBe('Shoe')
      const row = await harness.db.prepare('SELECT cover FROM content_public_subloc WHERE id = ?').bind(id).first<{ cover: string }>()
      expect(JSON.parse(row!.cover)).toEqual(COVER)
    })
  })

  describe('PUT /api/v1/public/:seed/edit/:id', () => {
    it('keeps the other translations when one is edited', async () => {
      const id = await createPublished()

      const response = await publicClient.put(`${BASE}/edit/${id}`, { cover: { label: 'c', alt: { en: 'Boot' } } })

      expect(response.status).toBe(200)
      expect((await stored(id)).cover).toEqual({ label: 'c', alt: { it: 'Scarpa', en: 'Boot' } })
    })

    it('keeps English on the right row when rows read in Italian are reordered and sent back', async () => {
      const id = await createPublished()
      const read = await (await publicClient.get(`${BASE}?id=${id}&lang=it`)).json<EntryBody<string>>()

      const response = await publicClient.put(`${BASE}/edit/${id}`, { gallery: [...read.data.gallery].reverse() })

      expect(response.status).toBe(200)
      expect((await stored(id)).gallery).toEqual([GALLERY[1], GALLERY[0]])
    })

    it('answers 400 validation_failed for an edit leaving the group incomplete and changes nothing', async () => {
      const id = await createPublished()

      const response = await publicClient.put(`${BASE}/edit/${id}`, { cover: { alt: { it: null } } })

      expect(response.status).toBe(400)
      const body = await response.json<{ type: string }>()
      expect(body.type).toContain('validation_failed')
      expect((await stored(id)).cover).toEqual(COVER)
    })
  })
})
