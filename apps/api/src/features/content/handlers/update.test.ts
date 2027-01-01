// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import { Hono } from 'hono'
import type { Seed, SiteSettings } from '@beechcms/core'
import type { AppEnv } from '../../../types'
import { contentCrudApp } from '../crud.router'

const SEED: Seed = {
  slug: 'articles',
  label: 'Articles',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_title', alias: 'title', label: 'Title', type: 'text', localized: true },
    { id: 'br_code', alias: 'code', label: 'Code', type: 'text' },
  ],
}

const CURRENT_ENTRY = {
  id: 'entry-1',
  slug: 'a',
  status: 'draft',
  updated_at: 1700000000,
  title: { it: 'Scarpa' },
  code: 'X',
}

const SETTINGS: SiteSettings = {
  siteTitle: 'Beech CMS',
  defaultLanguage: 'it',
  timezone: 'Europe/Rome',
  currency: 'EUR',
  companyName: null,
  companyWebsite: null,
  companyAbbreviation: null,
  locales: ['it', 'en'],
  defaultLocale: 'it',
  trashRetentionDays: 14,
  activityRetentionDays: 0,
  securityActivityRetentionDays: 0,
}

// The handler is mounted through the real router so the seed and body checks that precede it run too.
async function put(overrides: {
  body?: unknown
  ifMatchHeader?: string
  seed?: Seed
  current?: Record<string, unknown>
} = {}) {
  const { body, ifMatchHeader, seed = SEED, current = CURRENT_ENTRY } = overrides

  const update = vi.fn().mockResolvedValue(undefined)
  const app = new Hono<AppEnv>()
  app.use('*', async (context, next) => {
    context.set('getSeed', () => seed)
    context.set('repository', { findById: vi.fn().mockResolvedValue({ ...current }), update, existsSlug: vi.fn().mockResolvedValue(false) } as never)
    context.set('siteSettingsRepository', { getAll: vi.fn().mockResolvedValue(SETTINGS) } as never)
    context.set('idGenerator', { uuid: () => 'gen-id' } as never)
    context.set('jwtPayload', { sub: 'user-1', email: 'user@x.test' } as never)
    context.set('activityLogger', { log: vi.fn() } as never)
    context.set('scheduler', { waitUntil: vi.fn() } as never)
    context.set('automationRunner', { run: vi.fn().mockResolvedValue(undefined) } as never)
    await next()
  })
  app.route('/api/content', contentCrudApp)

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (ifMatchHeader !== undefined) headers['If-Match'] = ifMatchHeader
  const response = await app.request('/api/content/articles/entry-1', { method: 'PUT', headers, body: JSON.stringify(body) })
  return { response, update }
}

describe('updateHandler — localized fields', () => {
  // Regression guard: the read-modify-write race. Without an implicit guard, a concurrent write
  // landing between the read and the update would silently drop the translation it wrote.
  it('merges a localized write into the stored dictionary and guards it with the stored updated_at', async () => {
    const { response, update } = await put({ body: { title: { en: 'Shoe' } } })

    expect(response.status).toBe(200)

    expect(update).toHaveBeenCalledWith(
      SEED,
      'entry-1',
      expect.objectContaining({ title: { it: 'Scarpa', en: 'Shoe' } }),
      undefined,
      expect.objectContaining({ ifMatch: 1700000000 }),
    )
  })

  it('keeps the client If-Match over the implicit guard', async () => {
    const { response, update } = await put({ body: { title: { en: 'Shoe' } }, ifMatchHeader: '"1699999999"' })

    expect(response.status).toBe(200)

    expect(update).toHaveBeenCalledWith(
      SEED,
      'entry-1',
      expect.objectContaining({ title: { it: 'Scarpa', en: 'Shoe' } }),
      undefined,
      expect.objectContaining({ ifMatch: 1699999999 }),
    )
  })

  it('adds no implicit guard to a write that touches no localized branch', async () => {
    const { response, update } = await put({ body: { code: 'Y' } })

    expect(response.status).toBe(200)

    expect(update).toHaveBeenCalledWith(
      SEED,
      'entry-1',
      expect.objectContaining({ code: 'Y' }),
      undefined,
      expect.objectContaining({ ifMatch: undefined }),
    )
  })
})

describe('updateHandler — localized sub-fields', () => {
  const fields: Seed['branches'] = [
    { id: 'br_alt', alias: 'alt', label: 'Alt', type: 'text', localized: true, requiredOnUpdate: true },
  ]
  const seed: Seed = {
    ...SEED,
    branches: [
      { id: 'br_cover', alias: 'cover', label: 'Cover', type: 'group', fields },
      { id: 'br_gallery', alias: 'gallery', label: 'Gallery', type: 'repeater', fields },
    ],
  }
  const current = { ...CURRENT_ENTRY, cover: null, gallery: [{ _id: 'a', alt: { it: 'Uno', en: 'One' } }] }

  it('guards a write on a group with localized sub-fields with the updated_at it read', async () => {
    const { response, update } = await put({ seed, current, body: { cover: { alt: 'Scarpa' } } })

    expect(response.status).toBe(200)
    expect(update).toHaveBeenCalledWith(
      seed,
      'entry-1',
      expect.objectContaining({ cover: { alt: { it: 'Scarpa' } } }),
      undefined,
      expect.objectContaining({ ifMatch: 1700000000 }),
    )
  })

  it('answers 400 and writes nothing when the merged group lacks the required default language', async () => {
    const { response, update } = await put({ seed, current, body: { cover: { alt: { en: 'Shoe' } } } })

    expect(response.status).toBe(400)
    const { errors } = await response.json<{ errors: { field: string }[] }>()
    expect(errors.map((error) => error.field)).toContain('cover.alt')
    expect(update).not.toHaveBeenCalled()
  })

  it('answers 400 and writes nothing when rows without _id would lose translations', async () => {
    const { response, update } = await put({ seed, current, body: { gallery: [{ alt: 'Uno' }] } })

    expect(response.status).toBe(400)
    const { errors } = await response.json<{ errors: { field: string }[] }>()
    expect(errors.map((error) => error.field)).toContain('gallery[0]._id')
    expect(update).not.toHaveBeenCalled()
  })
})
