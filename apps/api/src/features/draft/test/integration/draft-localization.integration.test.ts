// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Draft slice — localization integration tier. Covers PUT .../draft and POST .../draft/publish
 * against real D1: a draft save merges into the pending draft (or live, when nothing is drafted
 * yet) rather than replacing it, and publish copies a complete dictionary onto the live row.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const SLUG = 'loc_draft'
const IMAGE = 'https://example.com/a.png'
const SUB_FIELDS = [
  { alias: 'image', label: 'Image', type: 'file' },
  { alias: 'alt', label: 'Alt', type: 'text', localized: true },
]

describe('draft slice — localization (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    // site_settings and seeds are shared tables the harness never resets between tests.
    await harness.db.prepare('DELETE FROM site_settings').run()
    await harness.db.prepare('DELETE FROM seeds WHERE slug = ?').bind(SLUG).run()

    const createdSeed = await admin.post('/api/seeds', {
      slug: SLUG,
      label: SLUG,
      allowDrafts: true,
      branches: [
        { alias: 'title', label: 'Title', type: 'text', localized: true, requiredOnCreate: true },
        { alias: 'cover', label: 'Cover', type: 'group', fields: SUB_FIELDS },
        { alias: 'gallery', label: 'Gallery', type: 'repeater', fields: SUB_FIELDS },
      ],
    })
    if (createdSeed.status !== 201) {
      throw new Error(`failed to provision seed '${SLUG}': ${createdSeed.status} ${JSON.stringify(await createdSeed.json())}`)
    }
    const configured = await admin.put('/api/settings', { locales: ['it', 'en', 'de', 'fr'], defaultLocale: 'it' })
    if (configured.status !== 200) {
      throw new Error(`failed to configure locales: ${configured.status}`)
    }
  })

  async function rawDraftTitle(entryId: string): Promise<unknown> {
    const row = await harness.db
      .prepare(`SELECT title FROM content_${SLUG}_drafts WHERE entry_id = ?`)
      .bind(entryId)
      .first<{ title: string | null }>()
    if (row?.title == null) return null
    try {
      return JSON.parse(row.title)
    } catch {
      return row.title
    }
  }

  async function rawLiveTitle(entrySlug: string): Promise<unknown> {
    const row = await harness.db
      .prepare(`SELECT title FROM content_${SLUG} WHERE slug = ?`)
      .bind(entrySlug)
      .first<{ title: string | null }>()
    if (row?.title == null) return null
    try {
      return JSON.parse(row.title)
    } catch {
      return row.title
    }
  }

  describe('PUT /api/content/:slug/:id/draft', () => {
    it('drafts a single translation on top of the live dictionary', async () => {
      const created = await admin.post(`/api/content/${SLUG}`, { title: { it: 'Scarpa' }, slug: 'scarpa', status: 'published' })
      expect(created.status).toBe(201) // precondition
      const { id } = await created.json<{ id: string }>()

      const response = await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { en: 'Shoe' } })

      expect(response.status).toBe(200)
      expect(await rawDraftTitle(id)).toEqual({ it: 'Scarpa', en: 'Shoe' })
      expect(await rawLiveTitle('scarpa')).toEqual({ it: 'Scarpa' })
    })

    it('builds on the pending draft rather than live for an already drafted field', async () => {
      const created = await admin.post(`/api/content/${SLUG}`, { title: { it: 'Scarpa' }, slug: 'scarpa2', status: 'published' })
      expect(created.status).toBe(201) // precondition
      const { id } = await created.json<{ id: string }>()
      const firstDraft = await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { en: 'Shoe' } })
      expect(firstDraft.status).toBe(200) // precondition

      const response = await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { it: 'Scarpetta' } })

      expect(response.status).toBe(200)
      expect(await rawDraftTitle(id)).toEqual({ it: 'Scarpetta', en: 'Shoe' })
    })

    // Both merge onto the live dictionary: without a guard the second write would drop the first translation.
    it('two first saves of different translations without a guard of their own never lose one silently', async () => {
      const created = await admin.post(`/api/content/${SLUG}`, { title: { it: 'Scarpa' }, slug: 'scarpa-guardless', status: 'published' })
      const { id } = await created.json<{ id: string }>()

      const responses = await Promise.all([
        admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { en: 'Shoe' } }),
        admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { de: 'Schuh' } }),
      ])

      const accepted = [{ en: 'Shoe' }, { de: 'Schuh' }].filter((_, index) => responses[index].status === 200)
      expect(responses.map((response) => response.status).filter((status) => status !== 200 && status !== 409)).toEqual([])
      expect(await rawDraftTitle(id)).toEqual(Object.assign({ it: 'Scarpa' }, ...accepted))
    })

    it('a PUT carrying a stale If-Match on a localized merge answers 409 draft-save-conflict and leaves the concurrent write intact', async () => {
      const created = await admin.post(`/api/content/${SLUG}`, { title: { it: 'Scarpa' }, slug: 'scarpa5', status: 'published' })
      expect(created.status).toBe(201) // precondition
      const { id } = await created.json<{ id: string }>()
      // Translator B reads the draft here (it/en), capturing its version to merge against later.
      const firstDraft = await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { en: 'Shoe' } })
      expect(firstDraft.status).toBe(200) // precondition
      const before = await harness.db
        .prepare(`SELECT updated_at FROM content_${SLUG}_drafts WHERE entry_id = ?`)
        .bind(id)
        .first<{ updated_at: number }>()

      // Translator A's save commits before B's PUT lands — the scenario the version guard exists
      // to catch. unixepoch() is second-granular, so force the "other writer" edit into a later second.
      await harness.db
        .prepare(`UPDATE content_${SLUG}_drafts SET title = ?, updated_at = updated_at + 10 WHERE entry_id = ?`)
        .bind(JSON.stringify({ it: 'Scarpa', en: 'Shoe', de: 'Schuh' }), id)
        .run()

      const response = await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { fr: 'Chaussure' } }, {
        headers: { 'If-Match': String(before!.updated_at) },
      })

      expect(response.status).toBe(409)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/draft-save-conflict')
      // Translator A's "de" translation must survive — not be overwritten by B's stale merge.
      expect(await rawDraftTitle(id)).toEqual({ it: 'Scarpa', en: 'Shoe', de: 'Schuh' })
    })

    it('a PUT carrying the current If-Match value applies the localized merge', async () => {
      const created = await admin.post(`/api/content/${SLUG}`, { title: { it: 'Scarpa' }, slug: 'scarpa6', status: 'published' })
      expect(created.status).toBe(201) // precondition
      const { id } = await created.json<{ id: string }>()
      const firstDraft = await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { en: 'Shoe' } })
      expect(firstDraft.status).toBe(200) // precondition
      const before = await harness.db
        .prepare(`SELECT updated_at FROM content_${SLUG}_drafts WHERE entry_id = ?`)
        .bind(id)
        .first<{ updated_at: number }>()

      const response = await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { de: 'Schuh' } }, {
        headers: { 'If-Match': String(before!.updated_at) },
      })

      expect(response.status).toBe(200)
      expect(await rawDraftTitle(id)).toEqual({ it: 'Scarpa', en: 'Shoe', de: 'Schuh' })
    })
  })

  describe('POST /api/content/:slug/:id/draft/publish', () => {
    it('publishes a complete dictionary', async () => {
      const created = await admin.post(`/api/content/${SLUG}`, { title: { it: 'Scarpa' }, slug: 'scarpa3', status: 'published' })
      expect(created.status).toBe(201) // precondition
      const { id } = await created.json<{ id: string }>()
      const draft = await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: { en: 'Shoe' } })
      expect(draft.status).toBe(200) // precondition

      const response = await admin.post(`/api/content/${SLUG}/${id}/draft/publish`)

      expect(response.status).toBe(200)
      expect(await rawLiveTitle('scarpa3')).toEqual({ it: 'Scarpa', en: 'Shoe' })
    })
  })

  describe('localized sub-fields', () => {
    async function createPublished(entrySlug: string): Promise<string> {
      const created = await admin.post(`/api/content/${SLUG}`, {
        title: 'Scarpa',
        slug: entrySlug,
        status: 'published',
        cover: { image: IMAGE, alt: { it: 'Scarpa', de: 'Schuh' } },
        gallery: [{ _id: 'a', image: IMAGE, alt: { it: 'Uno', en: 'One' } }],
      })
      expect(created.status).toBe(201) // precondition
      return (await created.json<{ id: string }>()).id
    }

    async function coverOf(table: string, idColumn: 'id' | 'entry_id', id: string): Promise<unknown> {
      const row = await harness.db.prepare(`SELECT cover FROM ${table} WHERE ${idColumn} = ?`).bind(id).first<{ cover: string | null }>()
      return row?.cover == null ? null : JSON.parse(row.cover)
    }

    it('drafts one translation on top of the published group', async () => {
      const id = await createPublished('sub-draft')

      const response = await admin.put(`/api/content/${SLUG}/${id}/draft`, { cover: { image: IMAGE, alt: { en: 'Shoe' } } })

      expect(response.status).toBe(200)
      expect(await coverOf(`content_${SLUG}_drafts`, 'entry_id', id)).toEqual({ image: IMAGE, alt: { it: 'Scarpa', de: 'Schuh', en: 'Shoe' } })
      expect(await coverOf(`content_${SLUG}`, 'id', id)).toEqual({ image: IMAGE, alt: { it: 'Scarpa', de: 'Schuh' } })
    })

    it('publishes the draft with every translation of the group', async () => {
      const id = await createPublished('sub-publish')
      const draft = await admin.put(`/api/content/${SLUG}/${id}/draft`, { cover: { image: IMAGE, alt: { en: 'Shoe' } } })
      expect(draft.status).toBe(200) // precondition

      const response = await admin.post(`/api/content/${SLUG}/${id}/draft/publish`)

      expect(response.status).toBe(200)
      expect(await coverOf(`content_${SLUG}`, 'id', id)).toEqual({ image: IMAGE, alt: { it: 'Scarpa', de: 'Schuh', en: 'Shoe' } })
    })

    it('answers 400 for rows without _id that would lose translations and drafts nothing', async () => {
      const id = await createPublished('sub-ambiguous')

      const response = await admin.put(`/api/content/${SLUG}/${id}/draft`, { gallery: [{ image: IMAGE, alt: 'Uno' }] })

      expect(response.status).toBe(400)
      const { errors } = await response.json<{ errors: { field: string }[] }>()
      expect(errors.map((error) => error.field)).toContain('gallery[0]._id')
      const count = await harness.db.prepare(`SELECT COUNT(*) AS n FROM content_${SLUG}_drafts WHERE entry_id = ?`).bind(id).first<{ n: number }>()
      expect(count?.n).toBe(0)
    })
  })

  describe('GET /api/content/drafts', () => {
    it('titles a pending draft of a localized display name in the default locale', async () => {
      const created = await admin.post(`/api/content/${SLUG}`, { title: { it: 'Bozza', en: 'Draft' }, slug: 'bozza', status: 'draft' })
      expect(created.status).toBe(201) // precondition
      const { id } = await created.json<{ id: string }>()

      const response = await admin.get('/api/content/drafts')

      expect(response.status).toBe(200)
      const body = await response.json<{ id: string; title: string }[]>()
      expect(body.find((draft) => draft.id === id)?.title).toBe('Bozza')
    })
  })
})
