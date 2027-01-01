// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'
import { PrivacyService, UnconfiguredPrivacyService, defineSeed } from '@beechcms/core'
import type { Seed, SeedRecord } from '@beechcms/core'
import { CANONICAL_SEEDS } from '@beechcms/testing'
import { D1MediaUsageRepository } from './d1-media-usage.repository'

type Row = Record<string, string | null>

const TEST_MASTER_KEY = 'test-master-key-32-chars-long!!'
const CDN_URL = 'https://cdn.example.com'

const POSTS_LIVE_SQL = 'SELECT id, deleted_at, body, image, cover, gallery FROM content_posts'
const POSTS_DRAFTS_SQL = 'SELECT entry_id, body, image, cover, gallery FROM content_posts_drafts'
const POSTS_DRAFTS_COLUMNS_SQL = 'PRAGMA table_info(content_posts_drafts)'
const TEMPLATES_SQL = 'SELECT id, seed_slug, field_values FROM entry_templates'
const AVATARS_SQL = 'SELECT id, avatar_url FROM users WHERE avatar_url IS NOT NULL'

/**
 * A D1 double answering each statement with the rows registered for its exact SQL, and an empty set otherwise.
 * The drafts table of `posts` exists unless a test says otherwise.
 */
function makeDb(resultsBySql: Record<string, Row[] | Error | null> = {}) {
  const prepared: string[] = []
  const db = {
    prepare: (sql: string) => {
      prepared.push(sql)
      const all = async () => {
        const answer = sql in resultsBySql || sql !== POSTS_DRAFTS_COLUMNS_SQL ? resultsBySql[sql] : [{ name: 'entry_id' }]
        if (answer instanceof Error) throw answer
        return { results: answer === undefined ? [] : answer }
      }
      return { all, bind: () => ({ all }) }
    },
  } as unknown as D1Database
  return { db, prepared }
}

/** A local seed for the branch types the canonical `posts` seed lacks (json, confidential, restricted). */
function seedOf(slug: string, branches: Seed['branches']): Seed {
  return defineSeed({ slug, label: slug, displayNameAlias: 'title', branches })
}

function recordOf(definition: Seed, status: SeedRecord['status'] = 'active'): SeedRecord {
  return { slug: definition.slug, definition, status, source: 'runtime', createdAt: 0, updatedAt: 0 }
}

function seedSource(...records: SeedRecord[]) {
  return { listAll: vi.fn(async () => records) }
}

/** Canonical `posts`: media-bearing branches `body` (richtext), `image` (file), `cover` (group) and `gallery` (repeater), drafts allowed. */
const posts = CANONICAL_SEEDS.find(seed => seed.slug === 'posts') as unknown as Seed

const unconfiguredPrivacy = new UnconfiguredPrivacyService()

describe('D1MediaUsageRepository', () => {
  const privacy = new PrivacyService(TEST_MASTER_KEY)

  it('protects a file held only by an entry template from being reported as an orphan', async () => {
    const { db } = makeDb({
      [TEMPLATES_SQL]: [{ id: 't1', seed_slug: 'posts', field_values: '{"br_06":{"v":"http://localhost/api/media/template-cover.png"}}' }],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

    const index = await repo.scan()

    expect([...index.references.keys()]).toEqual(['template-cover.png'])
    expect(index.references.get('template-cover.png')).toEqual([{ kind: 'entry_template', seedSlug: 'posts', templateId: 't1' }])
  })

  it('reads only templates and avatars for an empty seed list', async () => {
    const { db, prepared } = makeDb()
    const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

    const index = await repo.scan()

    expect(index.references.size).toBe(0)
    // `users` has no seed representation, so it is scanned unconditionally (#736).
    expect(prepared).toEqual([TEMPLATES_SQL, AVATARS_SQL])
  })

  it('skips seeds with no media-bearing branches', async () => {
    const { db, prepared } = makeDb()
    const seedWithoutMedia = seedOf('notes', [{ id: 'br_01', alias: 'title', type: 'text', label: 'Title' }])
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(seedWithoutMedia)), privacy)

    const index = await repo.scan()

    expect(index.references.size).toBe(0)
    expect(prepared).toEqual([TEMPLATES_SQL, AVATARS_SQL])
  })

  it('extracts referenced media keys from file columns', async () => {
    const { db, prepared } = makeDb({
      [POSTS_LIVE_SQL]: [
        { id: 'e1', deleted_at: null, body: '/api/media/img2.png /api/media/img3%20spaced.jpg', image: '/api/media/image1.jpg' },
        { id: 'e2', deleted_at: null, body: 'no-media-here', image: null },
      ],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect(prepared).toContain(POSTS_LIVE_SQL)
    expect([...index.references.keys()].sort()).toEqual(['image1.jpg', 'img2.png', 'img3 spaced.jpg'])
  })

  it('handles null or missing results gracefully', async () => {
    const { db } = makeDb({ [POSTS_LIVE_SQL]: null })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect(index.references.size).toBe(0)
  })

  it('reads the drafts table of a seed that allows drafts', async () => {
    const { db, prepared } = makeDb({ [POSTS_DRAFTS_SQL]: [{ entry_id: 'e1', body: null, image: '/api/media/draft.jpg' }] })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf({ ...posts, allowDrafts: true })), privacy)

    const index = await repo.scan()

    expect(prepared).toContain(POSTS_DRAFTS_SQL)
    expect([...index.references.keys()]).toEqual(['draft.jpg'])
  })

  it('skips a content table that does not exist yet', async () => {
    const missing = new Error('D1_ERROR: no such table: content_posts: SQLITE_ERROR')
    const { db } = makeDb({ [POSTS_LIVE_SQL]: missing })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect(index.references.size).toBe(0)
  })

  it('propagates any other read failure instead of reporting the files as unreferenced', async () => {
    const { db } = makeDb({ [POSTS_LIVE_SQL]: new Error('D1_ERROR: no such column: image: SQLITE_ERROR') })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const scan = repo.scan()

    await expect(scan).rejects.toThrow('no such column')
  })

  it('handles malformed percent-encoded media URLs without throwing URIError', async () => {
    const { db } = makeDb({
      [POSTS_LIVE_SQL]: [
        { id: 'e1', deleted_at: null, body: '/api/media/malformed%99%ZZ% /api/media/another-valid.png', image: '/api/media/valid.jpg' },
      ],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect([...index.references.keys()].sort()).toEqual(['another-valid.png', 'valid.jpg'])
  })

  it('extracts referenced media keys embedded in richtext and json columns, not just file columns', async () => {
    const mixed = seedOf('articles', [
      { id: 'br_01', alias: 'cover', type: 'file', label: 'Cover' },
      { id: 'br_02', alias: 'body', type: 'richtext', label: 'Body' },
      { id: 'br_03', alias: 'meta', type: 'json', label: 'Meta' },
    ])
    const liveSql = 'SELECT id, deleted_at, cover, body, meta FROM content_articles'
    const { db, prepared } = makeDb({
      [liveSql]: [
        {
          id: 'e1',
          deleted_at: null,
          cover: '/api/media/cover.jpg',
          body: '<p><img src="/api/media/embedded-richtext.png"></p>',
          meta: '{"gallery":["/api/media/embedded-json.png"]}',
        },
      ],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(mixed)), privacy)

    const index = await repo.scan()

    expect(prepared).toContain(liveSql)
    expect([...index.references.keys()].sort()).toEqual(['cover.jpg', 'embedded-json.png', 'embedded-richtext.png'])
  })

  it('protects an active user avatar from being reported as an orphan (#736)', async () => {
    const { db, prepared } = makeDb({ [AVATARS_SQL]: [{ id: 'u1', avatar_url: '/api/media/avatar-user.png' }] })
    const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

    const index = await repo.scan()

    expect(prepared).toContain(AVATARS_SQL)
    expect([...index.references.keys()]).toEqual(['avatar-user.png'])
  })

  it('attributes an avatar reference to its user id', async () => {
    const { db } = makeDb({ [AVATARS_SQL]: [{ id: 'u1', avatar_url: '/api/media/avatar-user.png' }] })
    const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

    const index = await repo.scan()

    expect(index.references.get('avatar-user.png')).toEqual([{ kind: 'avatar', userId: 'u1' }])
  })

  it('reads the tables of a soft-deleted seed and reports its entry file', async () => {
    const { db } = makeDb({ [POSTS_LIVE_SQL]: [{ id: 'e1', deleted_at: null, body: null, image: '/api/media/restorable.png' }] })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts, 'deleted')), privacy)

    const index = await repo.scan()

    expect(index.references.get('restorable.png')).toEqual([
      { kind: 'entry', seedSlug: 'posts', entryId: 'e1', fields: ['image'], state: 'live' },
    ])
  })

  it('reports a key held only inside a repeater column', async () => {
    const withRepeater = seedOf('pages', [
      {
        id: 'br_01',
        alias: 'slides',
        type: 'repeater',
        label: 'Slides',
        fields: [{ id: 'br_02', alias: 'image_url', label: 'Image URL', type: 'text' }],
      },
    ])
    const { db } = makeDb({
      'SELECT id, deleted_at, slides FROM content_pages': [
        { id: 'p1', deleted_at: null, slides: '[{"image_url":"/api/media/slide-one.png"}]' },
      ],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(withRepeater)), privacy)

    const index = await repo.scan()

    expect(index.references.get('slide-one.png')).toEqual([
      { kind: 'entry', seedSlug: 'pages', entryId: 'p1', fields: ['slides'], state: 'live' },
    ])
  })

  it('maps a rich-text transform URL to its storage key', async () => {
    // The old scan stopped at `"` but not at `?`, so a transform URL hid its file.
    const { db } = makeDb({
      [POSTS_LIVE_SQL]: [
        { id: 'p1', deleted_at: null, body: '<img src="/api/media/photo.png?w=320">', image: null },
      ],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect([...index.references.keys()]).toEqual(['photo.png'])
  })

  it('recognises a reference in CDN form', async () => {
    const { db } = makeDb({
      [POSTS_LIVE_SQL]: [{ id: 'e1', deleted_at: null, body: null, image: `${CDN_URL}/api/media/cdn-image.png` }],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect([...index.references.keys()]).toEqual(['cdn-image.png'])
  })

  describe('confidential values', () => {
    const confidentialSeed = seedOf('vault', [
      { id: 'br_01', alias: 'secret_file', type: 'file', label: 'Secret', policies: { classification: 'confidential' } },
    ])
    const vaultSql = 'SELECT id, deleted_at, secret_file FROM content_vault'

    it('decrypts a confidential file column and reports its key', async () => {
      const sealed = await privacy.encrypt('/api/media/sealed-file.png')
      const { db } = makeDb({ [vaultSql]: [{ id: 'v1', deleted_at: null, secret_file: sealed }] })
      const repo = new D1MediaUsageRepository(db, seedSource(recordOf(confidentialSeed)), privacy)

      const index = await repo.scan()

      expect(index.references.get('sealed-file.png')).toEqual([
        { kind: 'entry', seedSlug: 'vault', entryId: 'v1', fields: ['secret_file'], state: 'live' },
      ])
    })

    it('rejects when a confidential value cannot be decrypted', async () => {
      const sealed = await privacy.encrypt('/api/media/sealed-file.png')
      const { db } = makeDb({ [vaultSql]: [{ id: 'v1', deleted_at: null, secret_file: sealed }] })
      const repo = new D1MediaUsageRepository(db, seedSource(recordOf(confidentialSeed)), unconfiguredPrivacy)

      const scan = repo.scan()

      // An unreadable value is unknown, never unused: reporting it as unreferenced would let a purge delete it.
      await expect(scan).rejects.toThrow()
    })
  })

  it('never selects a restricted branch column', async () => {
    const withRestricted = seedOf('accounts', [
      { id: 'br_01', alias: 'avatar', type: 'file', label: 'Avatar' },
      { id: 'br_02', alias: 'pin_image', type: 'file', label: 'Pin image', policies: { classification: 'restricted' } },
    ])
    const { db, prepared } = makeDb()
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(withRestricted)), privacy)

    await repo.scan()

    expect(prepared).toContain('SELECT id, deleted_at, avatar FROM content_accounts')
    expect(prepared.some(sql => sql.includes('pin_image'))).toBe(false)
  })

  it('decrypts a sealed entry template value and attributes it to the template seed and id', async () => {
    const sealed = await privacy.encrypt(JSON.stringify('/api/media/sealed-template.png'))
    const { db } = makeDb({
      [TEMPLATES_SQL]: [{ id: 't9', seed_slug: 'posts', field_values: JSON.stringify({ br_06: { enc: sealed } }) }],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

    const index = await repo.scan()

    expect(index.references.get('sealed-template.png')).toEqual([{ kind: 'entry_template', seedSlug: 'posts', templateId: 't9' }])
  })

  it('rejects when a sealed template value cannot be decrypted', async () => {
    const sealed = await privacy.encrypt(JSON.stringify('/api/media/sealed-template.png'))
    const { db } = makeDb({
      [TEMPLATES_SQL]: [{ id: 't9', seed_slug: 'posts', field_values: JSON.stringify({ br_06: { enc: sealed } }) }],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(), unconfiguredPrivacy)

    const scan = repo.scan()

    await expect(scan).rejects.toThrow()
  })

  it('reads the drafts table of a seed whose allowDrafts is false', async () => {
    const { db, prepared } = makeDb({ [POSTS_DRAFTS_SQL]: [{ entry_id: 'e1', body: null, image: '/api/media/leftover-draft.png' }] })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf({ ...posts, allowDrafts: false })), privacy)

    const index = await repo.scan()

    // A seed that stopped allowing drafts may still hold draft rows.
    expect(prepared).toContain(POSTS_DRAFTS_SQL)
    expect([...index.references.keys()]).toEqual(['leftover-draft.png'])
  })

  it('gives an entry holding the file in two fields and in its draft one live reference listing both fields', async () => {
    const { db } = makeDb({
      [POSTS_LIVE_SQL]: [{ id: 'e1', deleted_at: null, body: '/api/media/shared.png', image: '/api/media/shared.png' }],
      [POSTS_DRAFTS_SQL]: [{ entry_id: 'e1', body: null, image: '/api/media/shared.png' }],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect(index.references.get('shared.png')).toEqual([
      { kind: 'entry', seedSlug: 'posts', entryId: 'e1', fields: ['body', 'image'], state: 'live' },
    ])
  })

  it('marks a reference held only by a draft as draft', async () => {
    const { db } = makeDb({
      [POSTS_LIVE_SQL]: [{ id: 'e1', deleted_at: null, body: null, image: null }],
      [POSTS_DRAFTS_SQL]: [{ entry_id: 'e1', body: null, image: '/api/media/draft-only.png' }],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect(index.references.get('draft-only.png')).toEqual([
      { kind: 'entry', seedSlug: 'posts', entryId: 'e1', fields: ['image'], state: 'draft' },
    ])
  })

  it('marks a reference held by a trashed row as trash', async () => {
    const { db } = makeDb({
      [POSTS_LIVE_SQL]: [{ id: 'e1', deleted_at: '1700000000', body: null, image: '/api/media/trashed.png' }],
    })
    const repo = new D1MediaUsageRepository(db, seedSource(recordOf(posts)), privacy)

    const index = await repo.scan()

    expect(index.references.get('trashed.png')).toEqual([
      { kind: 'entry', seedSlug: 'posts', entryId: 'e1', fields: ['image'], state: 'trash' },
    ])
  })

  describe('readEntryTitles', () => {
    const titleSql = 'SELECT id, title AS title FROM content_notes WHERE id IN (SELECT value FROM json_each(?))'
    const plainSeed = seedOf('notes', [{ id: 'br_01', alias: 'title', type: 'text', label: 'Title' }])
    const confidentialTitleSeed = seedOf('notes', [
      { id: 'br_01', alias: 'title', type: 'text', label: 'Title', policies: { classification: 'confidential' } },
    ])
    const restrictedTitleSeed = seedOf('notes', [
      { id: 'br_01', alias: 'title', type: 'text', label: 'Title', policies: { classification: 'restricted' } },
    ])

    it('maps ids to the display column and queries without a deleted_at filter, so trashed entries keep a title', async () => {
      const { db, prepared } = makeDb({ [titleSql]: [{ id: 'e1', title: 'Live' }, { id: 'e2', title: 'Trashed' }] })
      const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

      const titles = await repo.readEntryTitles(plainSeed, ['e1', 'e2'])

      expect(Object.fromEntries(titles)).toEqual({ e1: 'Live', e2: 'Trashed' })
      expect(prepared).toEqual([titleSql])
      expect(prepared[0]).not.toContain('deleted_at')
    })

    it('decrypts an encrypt-classified display branch', async () => {
      const sealed = await privacy.encrypt('Secret title')
      const { db } = makeDb({ [titleSql]: [{ id: 'e1', title: sealed }] })
      const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

      const titles = await repo.readEntryTitles(confidentialTitleSeed, ['e1'])

      expect(titles.get('e1')).toBe('Secret title')
    })

    it('leaves out an entry whose value fails to decrypt and still resolves', async () => {
      const sealed = await privacy.encrypt('Secret title')
      const { db } = makeDb({ [titleSql]: [{ id: 'e1', title: sealed }, { id: 'e2', title: null }] })
      const repo = new D1MediaUsageRepository(db, seedSource(), unconfiguredPrivacy)

      const titles = await repo.readEntryTitles(confidentialTitleSeed, ['e1', 'e2'])

      expect(titles.size).toBe(0)
    })

    it('runs no query for empty ids or a hash-classified display branch', async () => {
      const { db, prepared } = makeDb()
      const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

      const forEmptyIds = await repo.readEntryTitles(plainSeed, [])
      const forHashBranch = await repo.readEntryTitles(restrictedTitleSeed, ['e1'])

      expect(forEmptyIds.size).toBe(0)
      expect(forHashBranch.size).toBe(0)
      expect(prepared).toEqual([])
    })

    it('returns an empty map when the table does not exist', async () => {
      const { db } = makeDb({ [titleSql]: new Error('D1_ERROR: no such table: content_notes: SQLITE_ERROR') })
      const repo = new D1MediaUsageRepository(db, seedSource(), privacy)

      const titles = await repo.readEntryTitles(plainSeed, ['e1'])

      expect(titles.size).toBe(0)
    })
  })
})
