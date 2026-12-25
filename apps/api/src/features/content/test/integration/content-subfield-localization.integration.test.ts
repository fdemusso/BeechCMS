// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — localized sub-fields, integration tier. Covers against real D1 how groups and repeater
 * rows with localized sub-fields are merged, required and refused on write.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const IMAGE = 'https://example.com/a.png'
const OTHER_IMAGE = 'https://example.com/b.png'

const required = { requiredOnCreate: true, requiredOnUpdate: true }
const BRANCHES = [
  { alias: 'title', label: 'Title', type: 'text' },
  {
    alias: 'cover', label: 'Cover', type: 'group', fields: [
      { alias: 'image', label: 'Image', type: 'file', ...required },
      { alias: 'alt', label: 'Alt', type: 'text', localized: true, ...required },
      { alias: 'caption', label: 'Caption', type: 'text', localized: true },
    ],
  },
  {
    alias: 'gallery', label: 'Gallery', type: 'repeater', fields: [
      { alias: 'image', label: 'Image', type: 'file' },
      { alias: 'alt', label: 'Alt', type: 'text', localized: true, ...required },
    ],
  },
]

interface Row {
  _id: string
  image?: string
  alt?: unknown
}

let provisioned = 0

describe('content slice — localized sub-fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let slug: string

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    // site_settings is a shared key-value table the harness never resets between tests.
    await harness.db.prepare('DELETE FROM site_settings').run()
    slug = `subloc_content_${++provisioned}`
    const createdSeed = await admin.post('/api/seeds', { slug, label: slug, branches: BRANCHES })
    if (createdSeed.status !== 201) {
      throw new Error(`failed to provision seed '${slug}': ${createdSeed.status} ${JSON.stringify(await createdSeed.json())}`)
    }
    await configureLocales(['it', 'en', 'de'], 'it')
  })

  async function configureLocales(locales: string[], defaultLocale: string): Promise<void> {
    const configured = await admin.put('/api/settings', { locales, defaultLocale })
    if (configured.status !== 200) throw new Error(`failed to configure locales: ${configured.status}`)
  }

  async function createEntry(body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(`/api/content/${slug}`, { slug: 'entry', title: 'Entry', ...body })
    if (created.status !== 201) throw new Error(`failed to create entry: ${created.status} ${await created.text()}`)
    return (await created.json<{ id: string }>()).id
  }

  async function stored(column: 'cover' | 'gallery'): Promise<unknown> {
    const row = await harness.db.prepare(`SELECT ${column} FROM content_${slug} WHERE slug = 'entry'`).first<Record<string, string | null>>()
    const value = row?.[column]
    return value == null ? null : JSON.parse(value)
  }

  async function entryCount(): Promise<number> {
    const row = await harness.db.prepare(`SELECT COUNT(*) AS n FROM content_${slug}`).first<{ n: number }>()
    return row!.n
  }

  async function errorFields(response: Response): Promise<string[]> {
    const body = await response.json<{ errors: { field: string }[] }>()
    return body.errors.map((issue) => issue.field)
  }

  const COVER = { image: IMAGE, alt: { it: 'Scarpa', en: 'Shoe' } }
  const GALLERY = [
    { _id: 'a', image: IMAGE, alt: { it: 'Uno', en: 'One' } },
    { _id: 'b', image: IMAGE, alt: { it: 'Due', en: 'Two' } },
  ]

  describe('POST /api/content/:slug', () => {
    it('stores a plain alt under the default language', async () => {
      const response = await admin.post(`/api/content/${slug}`, { slug: 'entry', cover: { image: IMAGE, alt: 'Scarpa' } })

      expect(response.status).toBe(201)
      expect(await stored('cover')).toEqual({ image: IMAGE, alt: { it: 'Scarpa' } })
    })

    it('answers 400 at cover.alt without the default language and creates no row', async () => {
      const response = await admin.post(`/api/content/${slug}`, { slug: 'entry', cover: { image: IMAGE, alt: { en: 'Shoe' } } })

      expect(response.status).toBe(400)
      expect(await errorFields(response)).toContain('cover.alt')
      expect(await entryCount()).toBe(0)
    })
  })

  describe('PUT /api/content/:slug/:id', () => {
    it('adds English and keeps Italian', async () => {
      const id = await createEntry({ cover: { image: IMAGE, alt: 'Scarpa' } })

      const response = await admin.put(`/api/content/${slug}/${id}`, { cover: { image: IMAGE, alt: { en: 'Shoe' } } })

      expect(response.status).toBe(200)
      expect(await stored('cover')).toEqual(COVER)
    })

    it('keeps the translations of an omitted alt and replaces the image', async () => {
      const id = await createEntry({ cover: COVER })

      const response = await admin.put(`/api/content/${slug}/${id}`, { cover: { image: OTHER_IMAGE } })

      expect(response.status).toBe(200)
      expect(await stored('cover')).toEqual({ ...COVER, image: OTHER_IMAGE })
    })

    it('answers 400 for an English-only alt on an entry without cover and leaves the column NULL', async () => {
      const id = await createEntry({})

      const response = await admin.put(`/api/content/${slug}/${id}`, { cover: { image: IMAGE, alt: { en: 'Shoe' } } })

      expect(response.status).toBe(400)
      expect(await errorFields(response)).toContain('cover.alt')
      expect(await stored('cover')).toBeNull()
    })

    it('answers 400 when the required default language is cleared and leaves the row unchanged', async () => {
      const id = await createEntry({ cover: COVER })

      const response = await admin.put(`/api/content/${slug}/${id}`, { cover: { image: IMAGE, alt: { it: null } } })

      expect(response.status).toBe(400)
      expect(await errorFields(response)).toEqual(['cover.alt'])
      expect(await stored('cover')).toEqual(COVER)
    })

    it('empties the column for cover: null', async () => {
      const id = await createEntry({ cover: COVER })

      const response = await admin.put(`/api/content/${slug}/${id}`, { cover: null })

      expect(response.status).toBe(200)
      expect(await stored('cover')).toBeNull()
    })

    it('edits one row after a default language change although the others lack the new language', async () => {
      const id = await createEntry({ gallery: [{ _id: 'a', alt: 'Uno' }, { _id: 'b', alt: 'Due' }] })
      await configureLocales(['it', 'en'], 'en')

      const response = await admin.put(`/api/content/${slug}/${id}`, {
        gallery: [{ _id: 'a', alt: { en: 'One' } }, { _id: 'b' }],
      })

      expect(response.status).toBe(200)
      expect(await stored('gallery')).toEqual([{ _id: 'a', alt: { it: 'Uno', en: 'One' } }, { _id: 'b', alt: { it: 'Due' } }])
    })

    it('keeps a group translation in a language removed from the settings', async () => {
      const id = await createEntry({ cover: { image: IMAGE, alt: { it: 'Scarpa', de: 'Schuh' } } })
      await configureLocales(['it', 'en'], 'it')

      const response = await admin.put(`/api/content/${slug}/${id}`, { cover: { image: IMAGE, alt: { en: 'Shoe' } } })

      expect(response.status).toBe(200)
      expect(await stored('cover')).toEqual({ image: IMAGE, alt: { it: 'Scarpa', de: 'Schuh', en: 'Shoe' } })
    })

    it('keeps English on the right row when rows are reversed and only Italian is sent', async () => {
      const id = await createEntry({ gallery: GALLERY })

      const response = await admin.put(`/api/content/${slug}/${id}`, {
        gallery: [{ _id: 'b', image: IMAGE, alt: 'Due' }, { _id: 'a', image: IMAGE, alt: 'Uno' }],
      })

      expect(response.status).toBe(200)
      expect(await stored('gallery')).toEqual([GALLERY[1], GALLERY[0]])
    })

    it('answers 400 for rows without _id that would lose translations and leaves the column unchanged', async () => {
      const id = await createEntry({ gallery: GALLERY })

      const response = await admin.put(`/api/content/${slug}/${id}`, { gallery: [{ image: IMAGE, alt: 'Uno' }] })

      expect(response.status).toBe(400)
      expect(await errorFields(response)).toEqual(['gallery[0]._id'])
      expect(await stored('gallery')).toEqual(GALLERY)
    })

    it('keeps a removed-language translation when a gallery is read and sent back', async () => {
      const id = await createEntry({ gallery: [{ _id: 'a', alt: { it: 'Uno', de: 'Eins' } }] })
      await configureLocales(['it', 'en'], 'it')
      const read = await (await admin.get(`/api/content/${slug}/${id}`)).json<{ gallery: Row[] }>()

      const response = await admin.put(`/api/content/${slug}/${id}`, { gallery: read.gallery })

      expect(response.status).toBe(200)
      expect(await stored('gallery')).toEqual([{ _id: 'a', alt: { it: 'Uno', de: 'Eins' } }])
    })
  })

  describe('PATCH /api/content/:slug/bulk', () => {
    it('refuses cover with 400 field-not-bulk-editable and writes nothing', async () => {
      const id = await createEntry({ cover: COVER })

      const response = await admin.patch(`/api/content/${slug}/bulk`, { ids: [id], fields: { cover: { image: OTHER_IMAGE } } })

      expect(response.status).toBe(400)
      const body = await response.json<{ type: string }>()
      expect(body.type).toContain('field-not-bulk-editable')
      expect(await stored('cover')).toEqual(COVER)
    })
  })

  describe('GET /api/content/:slug/export', () => {
    it('exports the sub-field dictionaries as NDJSON', async () => {
      await createEntry({ cover: COVER, gallery: GALLERY })

      const response = await admin.get(`/api/content/${slug}/export?format=ndjson`)

      expect(response.status).toBe(200)
      const lines = (await response.text()).trim().split('\n').filter(Boolean)
      expect(JSON.parse(lines.at(-1)!)).toMatchObject({ cover: COVER, gallery: GALLERY })
    })
  })
})
