// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import { D1ContentRepository } from './content.repository.d1'
import { EntryNotFoundError, SlugConflictError, RelationTargetNotFoundError, DraftConflictError, EntryConflictError, DraftSaveConflictError } from '@beechcms/core'
import type { Seed, IDeletionLedger } from '@beechcms/core'
import { FixedClock } from '@beechcms/testing'

const SEED = {
  slug: 'posts',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', type: 'text' },
    { id: 'br_02', alias: 'body', type: 'text' },
  ],
} as unknown as Seed

const NO_DRAFT_SEED = {
  slug: 'produtos',
  displayNameAlias: 'name',
  allowDrafts: false,
  branches: [{ id: 'br_01', alias: 'name', type: 'text' }],
} as unknown as Seed

// Seed with a numeric branch (mutateField / runBatch mutateField)
const NUMBER_SEED = {
  slug: 'products',
  displayNameAlias: 'name',
  allowDrafts: false,
  branches: [
    { id: 'br_01', alias: 'name', type: 'text' },
    { id: 'br_02', alias: 'stock', type: 'number' },
  ],
} as unknown as Seed

// Seed with a tags branch
const TAGS_SEED = {
  slug: 'posts',
  displayNameAlias: 'title',
  allowDrafts: false,
  branches: [
    { id: 'br_01', alias: 'title', type: 'text' },
    { id: 'br_02', alias: 'labels', type: 'tags' },
  ],
} as unknown as Seed

// Seed with a single relation branch (publishDraft validation)
const SREL_SEED = {
  slug: 'articles',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', type: 'text' },
    { id: 'br_02', alias: 'author', type: 'relation', multiple: false, targetSeed: 'authors' },
  ],
} as unknown as Seed

// Seed with a multi-relation branch
const M2M_SEED = {
  slug: 'articles',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', type: 'text' },
    { id: 'br_02', alias: 'tags', type: 'relation', multiple: true, targetSeed: 'tag' },
  ],
} as unknown as Seed

function makeMockDb(opts: {
  firstResult?: unknown
  allResults?: unknown[]
  runChanges?: number
  batchResults?: unknown[]
} = {}) {
  const { firstResult = null, allResults = [], runChanges = 1, batchResults = [] } = opts
  const runMock = vi.fn().mockResolvedValue({ success: true, meta: { changes: runChanges } })
  const firstMock = vi.fn().mockResolvedValue(firstResult)
  const allMock = vi.fn().mockResolvedValue({ results: allResults })
  const bindMock = vi.fn<(...args: any[]) => any>(() => ({ run: runMock, first: firstMock, all: allMock }))
  const stmt = { bind: bindMock, run: runMock, first: firstMock, all: allMock }
  const prepareMock = vi.fn<(...args: any[]) => any>(() => stmt)
  const batchMock = vi.fn().mockResolvedValue(batchResults)
  return { db: { prepare: prepareMock, batch: batchMock } as any, prepareMock, bindMock, runMock, firstMock, allMock, batchMock }
}

// ─── findMany ─────────────────────────────────────────────────────────────────

describe('D1ContentRepository', () => {
  describe('findMany', () => {
    it('returns mapped items and total from batch results', async () => {
      const row = { id: 'e1', slug: 'post-1', status: 'published', title: 'Hello', body: null, created_at: 1000, updated_at: 1000 }
      const { db } = makeMockDb({
        batchResults: [
          { results: [row] },
          { results: [{ total: 1 }] },
        ],
      })
      const result = await new D1ContentRepository(db).findMany(SEED, { pagination: { limit: 10, offset: 0 } })
      expect(result.items).toHaveLength(1)
      expect(result.items[0].id).toBe('e1')
      expect(result.total).toBe(1)
    })

    it('returns empty items and zero total when table is empty', async () => {
      const { db } = makeMockDb({
        batchResults: [{ results: [] }, { results: [{ total: 0 }] }],
      })
      const result = await new D1ContentRepository(db).findMany(SEED, {})
      expect(result.items).toHaveLength(0)
      expect(result.total).toBe(0)
    })

    it('wraps D1 errors in RepositoryError', async () => {
      const { db } = makeMockDb()
      db.batch = vi.fn().mockRejectedValue(new Error('D1 error'))
      await expect(new D1ContentRepository(db).findMany(SEED, {})).rejects.toThrow('findMany')
    })

    it('preserves position field when row includes kanban join column', async () => {
      const row = { id: 'e1', slug: 'post-1', status: 'published', title: 'Hello', body: null, created_at: 1000, updated_at: 1000, position: 'a0' }
      const { db } = makeMockDb({
        batchResults: [
          { results: [row] },
          { results: [{ total: 1 }] },
        ],
      })
      const result = await new D1ContentRepository(db).findMany(SEED, { pagination: { limit: 10, offset: 0 } })
      expect(result.items[0].position).toBe('a0')
    })

    it('does not include position when row has no kanban join', async () => {
      const row = { id: 'e1', slug: 'post-1', status: 'published', title: 'Hello', body: null, created_at: 1000, updated_at: 1000 }
      const { db } = makeMockDb({
        batchResults: [
          { results: [row] },
          { results: [{ total: 1 }] },
        ],
      })
      const result = await new D1ContentRepository(db).findMany(SEED, { pagination: { limit: 10, offset: 0 } })
      expect(result.items[0].position).toBeUndefined()
    })

    it('correctly constructs query and total query with has_tag filter', async () => {
      const row = { id: 'e1', slug: 'post-1', status: 'published', title: 'Hello', labels: '["tag1"]', created_at: 1000, updated_at: 1000 }
      const { db, prepareMock } = makeMockDb({
        batchResults: [
          { results: [row] },
          { results: [{ total: 1 }] },
        ],
      })
      const result = await new D1ContentRepository(db).findMany(TAGS_SEED, {
        filters: [
          {
            column: 'labels',
            type: 'tags',
            conditions: [{ op: 'has_tag', value: 'tag1' }]
          }
        ],
        pagination: { limit: 10, offset: 0 }
      })
      expect(result.items).toHaveLength(1)
      expect(result.total).toBe(1)
      
      expect(prepareMock).toHaveBeenCalledTimes(2)
      const countSql = prepareMock.mock.calls[1][0]
      
      expect(countSql).toContain('SELECT COUNT(*) as total FROM')
      expect(countSql).toContain('EXISTS (SELECT 1 FROM json_each(labels)')
      expect(countSql).not.toContain('ORDER BY')
      expect(countSql).not.toContain('LIMIT')
    })
  })

  // ─── findById ───────────────────────────────────────────────────────────────

  describe('findMany on an encrypted field', () => {
    it('hashes each filtered value in its stored form, and leaves nulls unhashed', async () => {
      const seed = {
        slug: 'contacts',
        branches: [{ id: 'br_01', alias: 'salary', type: 'number', policies: { classification: 'confidential' } }],
      } as unknown as Seed
      const hash = vi.fn(async (value: string) => `hash-of-${value}`)
      const { db, batchMock, bindMock } = makeMockDb()
      batchMock.mockResolvedValueOnce([{ results: [] }, { results: [{ total: 0 }] }])

      await new D1ContentRepository(db, undefined, { hash, encrypt: vi.fn(), decrypt: vi.fn() }).findMany(seed, {
        filters: [{ column: 'salary', type: 'number', conditions: [{ op: 'eq', value: '1e2' }, { op: 'in', value: [200, null] as unknown as string[] }] }],
      })

      expect(hash.mock.calls).toEqual([['100'], ['200']])
      expect(bindMock.mock.calls[0]).toEqual(expect.arrayContaining(['hash-of-100', '["hash-of-200"]']))
    })
  })

  describe('findById on an encrypted field', () => {
    it('gives a decrypted number, date and boolean the type of an unencrypted column', async () => {
      const seed = {
        slug: 'contacts',
        branches: [
          { id: 'br_01', alias: 'salary', type: 'number', policies: { classification: 'confidential' } },
          { id: 'br_02', alias: 'born', type: 'date', format: 'date', policies: { classification: 'confidential' } },
          { id: 'br_03', alias: 'active', type: 'boolean', policies: { classification: 'confidential' } },
          { id: 'br_04', alias: 'code', type: 'text', policies: { classification: 'confidential' } },
        ],
      } as unknown as Seed
      const row = { id: 'e1', slug: 'c', status: 'draft', salary: '4200', born: '660787200', active: '1', code: '007', created_at: 0, updated_at: 0 }
      const { db } = makeMockDb({ firstResult: row })
      const decrypt = vi.fn(async (value: string) => value)

      const result = await new D1ContentRepository(db, undefined, { hash: vi.fn(), encrypt: vi.fn(), decrypt }).findById(seed, 'e1')

      expect(result).toMatchObject({ salary: 4200, born: '1990-12-10', active: true, code: '007' })
    })
  })

  describe('findById', () => {
    it('returns the entry when found', async () => {
      const row = { id: 'e1', slug: 'p', status: 'draft', title: 'T', body: null, created_at: 0, updated_at: 0 }
      const { db } = makeMockDb({ firstResult: row })
      const result = await new D1ContentRepository(db).findById(SEED, 'e1')
      expect(result.id).toBe('e1')
      expect(result.title).toBe('T')
    })

    it('throws EntryNotFoundError when the row does not exist', async () => {
      const { db } = makeMockDb({ firstResult: null })
      await expect(new D1ContentRepository(db).findById(SEED, 'missing')).rejects.toBeInstanceOf(EntryNotFoundError)
    })

    it('queries the correct content table', async () => {
      const { db, prepareMock } = makeMockDb({ firstResult: { id: 'e1', slug: null, status: 'draft', title: null, body: null } })
      await new D1ContentRepository(db).findById(SEED, 'e1')
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('content_posts'))
    })
  })

  // ─── findBySlug ─────────────────────────────────────────────────────────────

  describe('findBySlug', () => {
    it('returns the entry when the slug is found', async () => {
      const row = { id: 'e1', slug: 'my-post', status: 'published', title: 'T', body: null }
      const { db } = makeMockDb({ firstResult: row })
      const result = await new D1ContentRepository(db).findBySlug(SEED, 'my-post')
      expect(result.slug).toBe('my-post')
    })

    it('throws EntryNotFoundError when slug does not exist', async () => {
      const { db } = makeMockDb({ firstResult: null })
      await expect(new D1ContentRepository(db).findBySlug(SEED, 'ghost')).rejects.toBeInstanceOf(EntryNotFoundError)
    })
  })

  // ─── getFacets ───────────────────────────────────────────────────────────────

  describe('getFacets', () => {
    it('returns status counts mapped from status GROUP BY results', async () => {
      const { db } = makeMockDb({
        batchResults: [{ results: [{ status: 'published', count: 3 }, { status: 'draft', count: 1 }] }],
      })
      const result = await new D1ContentRepository(db).getFacets(SEED)
      expect(result.statuses).toEqual({ published: 3, draft: 1 })
    })

    it('returns empty tagsByColumn when seed has no tag branches', async () => {
      const { db } = makeMockDb({ batchResults: [{ results: [] }] })
      const result = await new D1ContentRepository(db).getFacets(SEED)
      expect(result.tagsByColumn).toEqual({})
    })
  })

  // ─── existsSlug ─────────────────────────────────────────────────────────────

  describe('existsSlug', () => {
    it('returns true when the slug row is found', async () => {
      const { db } = makeMockDb({ firstResult: { 1: 1 } })
      expect(await new D1ContentRepository(db).existsSlug(SEED, 'existing-slug')).toBe(true)
    })

    it('returns false when the slug row is not found', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1ContentRepository(db).existsSlug(SEED, 'new-slug')).toBe(false)
    })

    it('appends AND id != ? clause when excludeId is provided', async () => {
      const { db, bindMock } = makeMockDb({ firstResult: null })
      await new D1ContentRepository(db).existsSlug(SEED, 'slug', 'exclude-me')
      expect(bindMock).toHaveBeenCalledWith('slug', 'exclude-me')
    })
  })

  // ─── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    it('calls INSERT INTO the content table', async () => {
      const { db, prepareMock } = makeMockDb({ firstResult: null }) // existsSlug → null
      await new D1ContentRepository(db).create(SEED, 'new-id', 'my-slug', 'draft', { title: 'Hello' })
      const calls = prepareMock.mock.calls.map(c => c[0] as string)
      expect(calls.some(sql => sql.includes('INSERT INTO content_posts'))).toBe(true)
    })

    it('stamps created_at and updated_at from the injected clock', async () => {
      const { db, bindMock } = makeMockDb({ firstResult: null })
      await new D1ContentRepository(db, undefined, undefined, undefined, undefined, new FixedClock(7_000_000)).create(SEED, 'new-id', 'my-slug', 'draft', { title: 'Hello' })
      const insertBinds = bindMock.mock.calls.map(c => c as unknown[]).find(args => args.includes('new-id'))
      expect(insertBinds?.slice(-2)).toEqual([7000, 7000])
    })

    it('throws SlugConflictError when the slug already exists', async () => {
      const { db } = makeMockDb({ firstResult: { 1: 1 } }) // existsSlug → found
      await expect(
        new D1ContentRepository(db).create(SEED, 'id', 'taken-slug', 'draft', {}),
      ).rejects.toBeInstanceOf(SlugConflictError)
    })

    it('throws SlugConflictError when existsSlug passes but INSERT throws UNIQUE constraint error on slug', async () => {
      const { db, runMock } = makeMockDb({ firstResult: null }) // existsSlug → null (passes pre-check)
      const d1Error = new Error('D1_ERROR: UNIQUE constraint failed: content_posts.slug')
      runMock.mockRejectedValue(d1Error)
      await expect(
        new D1ContentRepository(db).create(SEED, 'new-id', 'my-slug', 'draft', { title: 'Hello' }),
      ).rejects.toBeInstanceOf(SlugConflictError)
    })
  })

  // ─── update ─────────────────────────────────────────────────────────────────

  describe('update', () => {
    it('calls UPDATE with provided status and branch data', async () => {
      const { db, prepareMock, runMock } = makeMockDb({ runChanges: 1 })
      runMock.mockResolvedValue({ success: true, meta: { changes: 1 } })
      await new D1ContentRepository(db).update(SEED, 'e1', { title: 'New' }, 'published')
      const calls = prepareMock.mock.calls.map(c => c[0] as string)
      expect(calls.some(sql => sql.includes('UPDATE content_posts'))).toBe(true)
    })

    it('throws EntryNotFoundError when no rows are updated', async () => {
      const { db } = makeMockDb({ runChanges: 0 })
      await expect(new D1ContentRepository(db).update(SEED, 'ghost', { title: 'X' })).rejects.toBeInstanceOf(EntryNotFoundError)
    })

    it('throws SlugConflictError when D1 throws a UNIQUE constraint error on slug', async () => {
      const { db, runMock } = makeMockDb({})
      const d1Error = new Error('D1_ERROR: UNIQUE constraint failed: content_posts.slug')
      runMock.mockRejectedValue(d1Error)
      await expect(
        new D1ContentRepository(db).update(SEED, 'e1', { slug: 'conflict-slug' }),
      ).rejects.toBeInstanceOf(SlugConflictError)
    })

    it('returns early without a DB call when there is nothing to update', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1ContentRepository(db).update(SEED, 'e1', {}) // no data, no status
      // existsSlug is not called; only prepare calls would be for UPDATE which shouldn't happen
      const updateCalls = prepareMock.mock.calls.filter(c => (c[0] as string).includes('UPDATE content_posts'))
      expect(updateCalls).toHaveLength(0)
    })

    it('adds an updated_at equality guard to the WHERE clause when ifMatch is set', async () => {
      const { db, prepareMock } = makeMockDb({ runChanges: 1 })
      await new D1ContentRepository(db).update(SEED, 'e1', { title: 'New' }, 'published', { ifMatch: 1000 })
      const updateSql = prepareMock.mock.calls
        .map(c => c[0] as string)
        .find(sql => sql.includes('UPDATE content_posts'))!
      expect(updateSql).toContain('WHERE id = ? AND deleted_at IS NULL AND updated_at = ?')
    })

    it('throws EntryConflictError when ifMatch no longer matches the live row and leaves it untouched', async () => {
      // firstResult backs both the pre-write findById() and the post-failure conflict check;
      // the live row exists with a different updated_at than the caller expected.
      const { db } = makeMockDb({ runChanges: 0, firstResult: { id: 'e1', slug: 'p', status: 'published', title: 'Live', updated_at: 2000 } })
      const error = await new D1ContentRepository(db)
        .update(SEED, 'e1', { title: 'Stale write' }, 'published', { ifMatch: 1000 })
        .catch(e => e)
      expect(error).toBeInstanceOf(EntryConflictError)
      expect((error as EntryConflictError).expectedUpdatedAt).toBe(1000)
      expect((error as EntryConflictError).actualUpdatedAt).toBe(2000)
    })

    it('throws EntryNotFoundError, not EntryConflictError, when ifMatch is set but the row does not exist', async () => {
      const { db } = makeMockDb({ runChanges: 0, firstResult: null })
      await expect(
        new D1ContentRepository(db).update(SEED, 'ghost', { title: 'X' }, 'published', { ifMatch: 1000 }),
      ).rejects.toBeInstanceOf(EntryNotFoundError)
    })
  })

  // ─── updateWithKanbanPosition ──────────────────────────────────────────────

  describe('updateWithKanbanPosition', () => {
    it('adds an updated_at equality guard to the axis-patch UPDATE when ctx.ifMatch is set', async () => {
      const { db, prepareMock, batchMock } = makeMockDb()
      batchMock.mockResolvedValueOnce([{ meta: { changes: 1 } }, { meta: { changes: 1 } }])
      await new D1ContentRepository(db).updateWithKanbanPosition(
        TAGS_SEED, 'e1', { labels: ['a', 'b'] }, 'a0', 'br_02', { actor: 'user-1', ifMatch: 1000 },
      )
      const updateSql = prepareMock.mock.calls
        .map(c => c[0] as string)
        .find(sql => sql.includes('UPDATE content_posts'))!
      expect(updateSql).toContain('WHERE id = ? AND deleted_at IS NULL AND updated_at = ?')
    })

    it('throws EntryConflictError, leaving the caller\'s result unresolved as success, when two concurrent tag swaps race: the second writer\'s ifMatch no longer matches the live row', async () => {
      // Simulates two clients reading the same `current` snapshot and racing to write their own
      // tag swap: the second writer's main-row UPDATE matches zero rows because the first writer
      // already advanced updated_at. firstResult backs the post-failure conflict check.
      const { db, batchMock, firstMock } = makeMockDb()
      // A version-checked move runs the position write first and the row write last; both refuse.
      batchMock.mockResolvedValueOnce([{ meta: { changes: 0 } }, { meta: { changes: 0 } }])
      firstMock.mockResolvedValueOnce({ updated_at: 2000 })

      const error = await new D1ContentRepository(db)
        .updateWithKanbanPosition(TAGS_SEED, 'e1', { labels: ['b', 'c'] }, 'a1', 'br_02', { actor: 'user-2', ifMatch: 1000 })
        .catch(e => e)

      expect(error).toBeInstanceOf(EntryConflictError)
      expect((error as EntryConflictError).expectedUpdatedAt).toBe(1000)
      expect((error as EntryConflictError).actualUpdatedAt).toBe(2000)
    })

    it('does not require ctx.ifMatch when patch is null (position-only reorder)', async () => {
      const { db, batchMock, prepareMock } = makeMockDb()
      batchMock.mockResolvedValueOnce([{ meta: { changes: 1 } }])
      const result = await new D1ContentRepository(db).updateWithKanbanPosition(
        TAGS_SEED, 'e1', null, 'a2', 'br_02', { actor: 'user-1' },
      )
      expect(result).toEqual({ success: true })
      const updateCalls = prepareMock.mock.calls.filter(c => (c[0] as string).includes('UPDATE content_posts'))
      expect(updateCalls).toHaveLength(0)
    })
  })

  // ─── softDelete / restore ─────────────────────────────────────────────────────

  describe('softDelete', () => {
    it('stamps deleted_at in seconds from the injected clock and renames the slug with the millisecond suffix', async () => {
      const row = { id: 'e1', slug: 'my-post', status: 'published', title: 'T', body: null }
      const { db, bindMock } = makeMockDb({ firstResult: row })
      const clock = new FixedClock(1_700_000_123_456)

      const result = await new D1ContentRepository(db, undefined, undefined, undefined, undefined, clock).softDelete(SEED, 'e1')

      expect(bindMock).toHaveBeenCalledWith(1_700_000_123, 'my-post_old_1700000123456', 'e1')
      expect(result.row.slug).toBe('my-post')
    })

    it('throws EntryNotFoundError when no live row matches', async () => {
      const { db } = makeMockDb({ firstResult: null })

      await expect(new D1ContentRepository(db).softDelete(SEED, 'missing')).rejects.toBeInstanceOf(EntryNotFoundError)
    })
  })

  describe('restore', () => {
    it('puts back the slug stripped of the _old_ suffix', async () => {
      const trashed = { id: 'e1', slug: 'my-post_old_1700000123456', status: 'published', title: 'T', body: null, deleted_at: 1_700_000_123 }
      const { db, bindMock } = makeMockDb({ firstResult: trashed, runChanges: 1 })
      const clock = new FixedClock(1_700_000_200_000)

      const result = await new D1ContentRepository(db, undefined, undefined, undefined, undefined, clock).restore(SEED, 'e1')

      expect(bindMock).toHaveBeenCalledWith('my-post', 1_700_000_200, 'e1')
      expect(result.row.slug).toBe('my-post')
    })

    it('falls back to <original>-restored-<id8>, built from the stripped slug, when the original slug is taken', async () => {
      const id = 'abcdef12-0000-4000-8000-000000000000'
      const trashed = { id, slug: 'my-post_old_1700000123456', status: 'published', title: 'T', body: null, deleted_at: 1_700_000_123 }
      const { db, bindMock, runMock } = makeMockDb({ firstResult: trashed, runChanges: 1 })
      runMock.mockRejectedValueOnce(new Error('D1_ERROR: UNIQUE constraint failed: content_posts.slug'))
      const clock = new FixedClock(1_700_000_200_000)

      const result = await new D1ContentRepository(db, undefined, undefined, undefined, undefined, clock).restore(SEED, id)

      expect(bindMock).toHaveBeenLastCalledWith('my-post-restored-abcdef12', 1_700_000_200, id)
      expect(result.row.slug).toBe('my-post-restored-abcdef12')
    })

    it('throws EntryNotFoundError when no trashed row matches', async () => {
      const { db } = makeMockDb({ firstResult: null })

      await expect(new D1ContentRepository(db).restore(SEED, 'missing')).rejects.toBeInstanceOf(EntryNotFoundError)
    })
  })

  // ─── purge ────────────────────────────────────────────────────────────────────

  describe('purge', () => {
    it('appends the ledger event, using the injected clock, before issuing DELETE', async () => {
      const row = { id: 'e1', slug: 'p', status: 'published', title: 'T', body: null }
      const { db, prepareMock } = makeMockDb({ firstResult: row })
      const appendOrder: string[] = []
      const ledger: IDeletionLedger = {
        append: vi.fn(async () => { appendOrder.push('append') }),
        withdraw: vi.fn(),
        list: vi.fn(),
      }
      const clock = new FixedClock(5000)

      const result = await new D1ContentRepository(db, undefined, undefined, undefined, ledger, clock).purge(SEED, 'e1')

      expect(result.ledgerWritten).toBe(true)
      expect(ledger.append).toHaveBeenCalledWith(expect.objectContaining({ entryId: 'e1', purgedAt: clock.nowSeconds() }))
      const sqls = prepareMock.mock.calls.map(c => c[0] as string)
      const deleteIndex = sqls.findIndex(s => s.includes('DELETE FROM content_posts'))
      expect(deleteIndex).toBeGreaterThan(-1)
      // The ledger append (recorded via appendOrder) must precede the DELETE statement:
      // a ledger failure must leave the row intact rather than erase data no restore
      // could undo (#470).
      expect(appendOrder).toEqual(['append'])
    })

    // Regression guard for #470: purge() used to DELETE the row before writing the GDPR
    // deletion ledger, so a ledger failure after a successful delete left an un-erasure
    // that no restore could ever surface. The ledger write must happen first.
    it('leaves the row undeleted when the deletion ledger write fails', async () => {
      const row = { id: 'e1', slug: 'p', status: 'published', title: 'T', body: null }
      const { db, prepareMock } = makeMockDb({ firstResult: row })
      const ledger: IDeletionLedger = {
        append: vi.fn().mockRejectedValue(new Error('R2 quota exceeded')),
        withdraw: vi.fn(),
        list: vi.fn(),
      }

      await expect(
        new D1ContentRepository(db, undefined, undefined, undefined, ledger).purge(SEED, 'e1'),
      ).rejects.toThrow('R2 quota exceeded')

      const sqls = prepareMock.mock.calls.map(c => c[0] as string)
      expect(sqls.some(s => s.includes('DELETE FROM content_posts'))).toBe(false)
    })

    it('selects only trashed rows by default', async () => {
      const { db, prepareMock } = makeMockDb({ firstResult: null })

      await expect(new D1ContentRepository(db).purge(SEED, 'e1')).rejects.toBeInstanceOf(EntryNotFoundError)

      const selectSql = prepareMock.mock.calls.map(c => c[0] as string).find(sql => sql.startsWith('SELECT'))
      expect(selectSql).toContain('deleted_at IS NOT NULL')
    })

    it('selects live rows too when the caller opts in with trashed: any', async () => {
      const { db, prepareMock } = makeMockDb({ firstResult: null })

      await expect(new D1ContentRepository(db).purge(SEED, 'e1', { trashed: 'any' })).rejects.toBeInstanceOf(EntryNotFoundError)

      const selectSql = prepareMock.mock.calls.map(c => c[0] as string).find(sql => sql.startsWith('SELECT'))
      expect(selectSql).not.toContain('deleted_at')
    })

    it('throws EntryNotFoundError when the entry does not exist', async () => {
      const { db } = makeMockDb({ firstResult: null })
      await expect(new D1ContentRepository(db).purge(SEED, 'missing')).rejects.toBeInstanceOf(EntryNotFoundError)
    })
  })

  // ─── saveDraft ───────────────────────────────────────────────────────────────

  describe('saveDraft', () => {
    it('calls INSERT OR REPLACE into the draft table', async () => {
      const { db, prepareMock } = makeMockDb({ allResults: [{ updated_at: 1 }] })
      await new D1ContentRepository(db).saveDraft(SEED, 'e1', { title: 'Draft title' })
      const sqls = prepareMock.mock.calls.map(c => c[0] as string)
      expect(sqls.some(s => s.includes('content_posts_drafts'))).toBe(true)
    })

    it('throws RepositoryError when seed does not allow drafts', async () => {
      const { db } = makeMockDb()
      await expect(new D1ContentRepository(db).saveDraft(NO_DRAFT_SEED, 'e1', {})).rejects.toThrow('Drafts not allowed')
    })

    it('merges _touched_fields atomically in SQL instead of a separate read-modify-write', async () => {
      // Regression test for #210: saveDraft used to SELECT _touched_fields, merge in
      // JS, then write it back — two overlapping calls for the same entryId could
      // race and clobber each other's touched-fields entry. The merge must happen
      // inside the same INSERT ... ON CONFLICT DO UPDATE statement.
      const { db, prepareMock } = makeMockDb({ allResults: [{ updated_at: 1 }] })
      await new D1ContentRepository(db).saveDraft(SEED, 'e1', { title: 'Draft title' })

      const sqls = prepareMock.mock.calls.map(c => c[0] as string)
      expect(sqls.some(s => s.includes('SELECT _touched_fields'))).toBe(false)

      const upsertSql = sqls.find(s => s.includes('ON CONFLICT(entry_id)'))!
      expect(upsertSql).toContain('json_each(COALESCE(_touched_fields')
      expect(upsertSql).toContain("json_each(excluded._touched_fields)")
    })

    it('writes live_snapshot_at only on insert, preserving it across autosaves', async () => {
      const { db, prepareMock } = makeMockDb({ allResults: [{ updated_at: 1 }] })

      await new D1ContentRepository(db).saveDraft(SEED, 'e1', { title: 'T' })

      const sql: string = prepareMock.mock.calls[0][0]
      expect(sql).toContain('(SELECT updated_at AS version FROM content_posts WHERE id = ?)')
      expect(sql).toContain('live_snapshot_at = COALESCE(live_snapshot_at, excluded.live_snapshot_at)')
    })

    it('adds an updated_at equality guard to the ON CONFLICT DO UPDATE clause when ifMatch is set', async () => {
      const { db, prepareMock } = makeMockDb({ allResults: [{ updated_at: 1001 }] })
      await new D1ContentRepository(db).saveDraft(SEED, 'e1', { title: 'New' }, { ifMatch: 1000 })
      const upsertSql = prepareMock.mock.calls.map(c => c[0] as string).find(sql => sql.includes('ON CONFLICT(entry_id)'))!
      expect(upsertSql).toMatch(/DO UPDATE SET .* WHERE updated_at = \?/s)
    })

    it('omits the WHERE guard entirely when no ifMatch is given', async () => {
      const { db, prepareMock } = makeMockDb({ allResults: [{ updated_at: 1001 }] })
      await new D1ContentRepository(db).saveDraft(SEED, 'e1', { title: 'New' })
      const upsertSql = prepareMock.mock.calls.map(c => c[0] as string).find(sql => sql.includes('ON CONFLICT(entry_id)'))!
      expect(upsertSql).not.toContain('WHERE updated_at')
    })

    it('throws DraftSaveConflictError when ifMatch no longer matches the pending draft and leaves it untouched', async () => {
      // firstResult backs the post-failure conflict check: the draft row exists with a different
      // updated_at than the caller expected.
      const { db } = makeMockDb({ allResults: [], firstResult: { entry_id: 'e1', updated_at: 2000 } })
      const error = await new D1ContentRepository(db)
        .saveDraft(SEED, 'e1', { title: 'Stale write' }, { ifMatch: 1000 })
        .catch(e => e)
      expect(error).toBeInstanceOf(DraftSaveConflictError)
      expect((error as DraftSaveConflictError).expectedUpdatedAt).toBe(1000)
      expect((error as DraftSaveConflictError).actualUpdatedAt).toBe(2000)
    })

    it('returns the new version when ifMatch is set and the write applies (no conflict)', async () => {
      const { db } = makeMockDb({ allResults: [{ updated_at: 1001 }] })
      await expect(
        new D1ContentRepository(db).saveDraft(SEED, 'e1', { title: 'Fresh write' }, { ifMatch: 1000 }),
      ).resolves.toBe(1001)
    })
  })

  // ─── getDraft ────────────────────────────────────────────────────────────────

  describe('getDraft', () => {
    it('returns null when seed does not allow drafts', async () => {
      const { db } = makeMockDb()
      expect(await new D1ContentRepository(db).getDraft(NO_DRAFT_SEED, 'e1')).toBeNull()
    })

    it('returns null when no draft row exists', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1ContentRepository(db).getDraft(SEED, 'e1')).toBeNull()
    })

    it('returns deserialized draft data for non-null branch values', async () => {
      const draftRow = { entry_id: 'e1', title: 'Draft T', body: null }
      const { db } = makeMockDb({ firstResult: draftRow })
      const result = await new D1ContentRepository(db).getDraft(SEED, 'e1')
      expect(result).not.toBeNull()
      expect(result!.title).toBe('Draft T')
      expect(result).not.toHaveProperty('body') // null branch values are omitted
    })
  })

  // ─── getVersionedDraft ──────────────────────────────────────────────────────

  describe('getVersionedDraft', () => {
    it('returns null when seed does not allow drafts', async () => {
      const { db } = makeMockDb()
      expect(await new D1ContentRepository(db).getVersionedDraft(NO_DRAFT_SEED, 'e1')).toBeNull()
    })

    it('returns null when no draft row exists', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1ContentRepository(db).getVersionedDraft(SEED, 'e1')).toBeNull()
    })

    it("returns the draft values with the row's updated_at", async () => {
      const { db } = makeMockDb({ firstResult: { entry_id: 'e1', title: 'Draft T', body: null, updated_at: 12345 } })
      expect(await new D1ContentRepository(db).getVersionedDraft(SEED, 'e1')).toEqual({ data: { title: 'Draft T' }, updatedAt: 12345 })
    })
  })

  // ─── hasDraft ─────────────────────────────────────────────────────────────────

  describe('hasDraft', () => {
    it('returns false immediately when seed does not allow drafts', async () => {
      const { db, prepareMock } = makeMockDb()
      expect(await new D1ContentRepository(db).hasDraft(NO_DRAFT_SEED, 'e1')).toBe(false)
      expect(prepareMock).not.toHaveBeenCalled()
    })

    it('returns true when a draft exists', async () => {
      const { db } = makeMockDb({ firstResult: { 1: 1 } })
      expect(await new D1ContentRepository(db).hasDraft(SEED, 'e1')).toBe(true)
    })

    it('returns false when no draft exists', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1ContentRepository(db).hasDraft(SEED, 'e1')).toBe(false)
    })
  })

  // ─── publishDraft ─────────────────────────────────────────────────────────────

  describe('publishDraft', () => {
    it('returns early when seed does not allow drafts', async () => {
      const { db, batchMock } = makeMockDb()
      await new D1ContentRepository(db).publishDraft(NO_DRAFT_SEED, 'e1')
      expect(batchMock).not.toHaveBeenCalled()
    })

    it('throws EntryNotFoundError when no draft exists', async () => {
      const { db } = makeMockDb({ firstResult: null })
      await expect(new D1ContentRepository(db).publishDraft(SEED, 'e1')).rejects.toBeInstanceOf(EntryNotFoundError)
    })

    it('publishes live draft entry directly when no mirror draft row exists', async () => {
      const { db, firstMock, runMock } = makeMockDb()
      firstMock
        .mockResolvedValueOnce(null) // no mirror draft
        .mockResolvedValueOnce({ updated_at: 1000 }) // live row with status = 'draft'
      await new D1ContentRepository(db).publishDraft(SEED, 'e1')
      expect(runMock).toHaveBeenCalled()
    })

    it('calls batch with the claim, UPDATE and DELETE statements when draft exists', async () => {
      const draftRow = { entry_id: 'e1', title: 'Draft', body: null, updated_at: 1000 }
      const { db, batchMock, firstMock } = makeMockDb()
      firstMock.mockResolvedValueOnce(draftRow)
      batchMock.mockResolvedValueOnce([{}, { meta: { changes: 1 } }])
      await new D1ContentRepository(db).publishDraft(SEED, 'e1')
      expect(batchMock).toHaveBeenCalledTimes(1)
      const batchArgs: any[] = batchMock.mock.calls[0][0]
      expect(batchArgs).toHaveLength(3)
    })

    it('throws DraftConflictError when the guarded live-row write matches no row', async () => {
      const draftRow = { entry_id: 'e1', title: 'Draft', body: null, live_snapshot_at: 1000 }
      const { db, firstMock, batchMock, prepareMock } = makeMockDb()
      batchMock.mockResolvedValueOnce([{ meta: { changes: 0 } }, { meta: { changes: 0 } }])
      firstMock
        .mockResolvedValueOnce(draftRow)
        .mockResolvedValueOnce({ updated_at: 2000 })

      const publish = new D1ContentRepository(db).publishDraft(SEED, 'e1')

      await expect(publish).rejects.toBeInstanceOf(DraftConflictError)
      // The regression guard: only a claimed draft is deleted, or the draft row goes while the live row
      // keeps the other writer's content. The claim is what carries the version condition.
      const deleteSql = prepareMock.mock.calls.map((c: unknown[]) => c[0] as string).find((s: string) => s.includes('DELETE FROM content_posts_drafts'))
      expect(deleteSql).toContain('WHERE entry_id = ? AND updated_at = ?')
    })

    it('binds the snapshot into the WHERE clause of the claim rather than comparing in application code', async () => {
      const draftRow = { entry_id: 'e1', title: 'Draft', body: null, live_snapshot_at: 1000 }
      const { db, firstMock, prepareMock, batchMock } = makeMockDb()
      firstMock.mockResolvedValueOnce(draftRow)
      batchMock.mockResolvedValueOnce([{}, { meta: { changes: 1 } }])

      await new D1ContentRepository(db).publishDraft(SEED, 'e1')

      const claimSql: string | undefined = prepareMock.mock.calls
        .map((c: unknown[]) => c[0] as string)
        .find((s: string) => s.startsWith('UPDATE content_posts_drafts'))
      expect(claimSql).toContain('WHERE id = ? AND (? IS NULL OR updated_at = ?) AND deleted_at IS NULL')
    })

    it('publishes a legacy draft whose live_snapshot_at is null', async () => {
      const draftRow = { entry_id: 'e1', title: 'Draft', body: null }
      const { db, firstMock, batchMock } = makeMockDb({ runChanges: 1 })
      firstMock.mockResolvedValueOnce(draftRow)
      batchMock.mockResolvedValueOnce([{}, { meta: { changes: 1 } }])

      await new D1ContentRepository(db).publishDraft(SEED, 'e1')

      expect(batchMock).toHaveBeenCalledTimes(1)
    })
  })

  // ─── deleteDraft ─────────────────────────────────────────────────────────────

  describe('deleteDraft', () => {
    it('returns early when seed does not allow drafts', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1ContentRepository(db).deleteDraft(NO_DRAFT_SEED, 'e1')
      expect(prepareMock).not.toHaveBeenCalled()
    })

    it('calls DELETE on the draft table when mirror draft exists', async () => {
      const { db, prepareMock, batchMock, firstMock } = makeMockDb()
      firstMock.mockResolvedValueOnce({ 1: 1 })
      await new D1ContentRepository(db).deleteDraft(SEED, 'e1')
      expect(batchMock).toHaveBeenCalled()
    })

    it('leaves the live entry alone and answers false when there is no pending draft', async () => {
      const { db, firstMock, runMock, batchMock } = makeMockDb()
      firstMock.mockResolvedValueOnce(null)

      const discarded = await new D1ContentRepository(db).deleteDraft(SEED, 'e1')

      expect(discarded).toBe(false)
      expect(runMock).not.toHaveBeenCalled()
      expect(batchMock).not.toHaveBeenCalled()
    })
  })

  // ─── many-to-many (Sprint 5) ──────────────────────────────────────────────────

  describe('findParentIdsByRelation', () => {
    it('returns distinct parent ids from the junction table for a multi-relation branch', async () => {
      const { db, prepareMock, bindMock } = makeMockDb({ allResults: [{ parent_id: 'p1' }, { parent_id: 'p2' }] })

      const result = await new D1ContentRepository(db).findParentIdsByRelation(M2M_SEED, 'tags', ['tag-1'], 500)

      expect(result).toEqual(['p1', 'p2'])
      const sql = prepareMock.mock.calls[0][0] as string
      expect(sql).toContain('rel_articles_tags')
      expect(bindMock).toHaveBeenCalledWith('["tag-1"]', 500)
    })

    it('returns an empty array without querying when targetIds is empty', async () => {
      const { db, prepareMock } = makeMockDb()

      const result = await new D1ContentRepository(db).findParentIdsByRelation(M2M_SEED, 'tags', [], 500)

      expect(result).toEqual([])
      expect(prepareMock).not.toHaveBeenCalled()
    })

    it('throws RepositoryError when branchAlias is not a multi-relation branch of the seed', async () => {
      const { db } = makeMockDb()

      await expect(new D1ContentRepository(db).findParentIdsByRelation(M2M_SEED, 'title', ['x'], 500))
        .rejects.toThrow("'title' is not a multi-relation branch")
    })
  })

  describe('many-to-many relations', () => {
    it('create: multi-relation values go to junction table, not main INSERT', async () => {
      const { db, prepareMock, batchMock } = makeMockDb({ firstResult: null })
      batchMock.mockResolvedValue([{ success: true, meta: { changes: 1 } }])

      await new D1ContentRepository(db).create(
        M2M_SEED, 'e1', 'art-1', 'draft',
        { title: 'Hello', tags: ['tag-1', 'tag-2'] },
      )

      const sqls = prepareMock.mock.calls.map((c: any[]) => c[0] as string)
      // Main INSERT must not contain 'tags'
      const insertSql = sqls.find(s => s.includes('INSERT INTO content_articles '))
      expect(insertSql).toBeDefined()
      expect(insertSql).not.toContain('tags')
      // Junction INSERTs must exist
      const junctionInserts = sqls.filter(s => s.includes('rel_articles_tags'))
      expect(junctionInserts.length).toBeGreaterThan(0)
    })

    it('create: uses batch when multi-relation values present', async () => {
      const { db, batchMock } = makeMockDb({ firstResult: null })
      batchMock.mockResolvedValue([{ success: true }])

      await new D1ContentRepository(db).create(
        M2M_SEED, 'e1', 'art-1', 'draft',
        { title: 'Hello', tags: ['tag-1'] },
      )

      expect(batchMock).toHaveBeenCalled()
    })

    it('update: replaces junction rows (DELETE + INSERT) in batch', async () => {
      const { db, prepareMock, batchMock } = makeMockDb({ runChanges: 1 })
      batchMock.mockResolvedValue([
        { success: true },
        { success: true },
        { meta: { changes: 1 } },
      ])

      await new D1ContentRepository(db).update(
        M2M_SEED, 'e1',
        { tags: ['tag-3', 'tag-4'] },
      )

      const sqls = prepareMock.mock.calls.map((c: any[]) => c[0] as string)
      expect(sqls.some(s => s.includes('DELETE FROM rel_articles_tags WHERE parent_id'))).toBe(true)
      expect(sqls.some(s => s.includes('INSERT INTO rel_articles_tags'))).toBe(true)
    })

    it('update: empty array deletes all junction rows', async () => {
      const { db, prepareMock, batchMock } = makeMockDb({ runChanges: 1 })
      batchMock.mockResolvedValue([{ success: true }, { meta: { changes: 1 } }])

      await new D1ContentRepository(db).update(M2M_SEED, 'e1', { tags: [] })

      const sqls = prepareMock.mock.calls.map((c: any[]) => c[0] as string)
      expect(sqls.some(s => s.includes('DELETE FROM rel_articles_tags WHERE parent_id'))).toBe(true)
      // No INSERT because array is empty
      expect(sqls.filter(s => s.includes('INSERT INTO rel_articles_tags'))).toHaveLength(0)
    })

    it('findById: attaches multi-relation ids from junction table', async () => {
      const row = { id: 'e1', slug: 'art-1', status: 'published', title: 'Hello', created_at: 0, updated_at: 0 }
      const { db, firstMock, batchMock } = makeMockDb({ firstResult: row })
      // First call: main SELECT; batch: junction query
      batchMock.mockResolvedValueOnce([{ results: [{ target_id: 'tag-1' }, { target_id: 'tag-2' }] }])

      const result = await new D1ContentRepository(db).findById(M2M_SEED, 'e1')
      expect(result.tags).toEqual(['tag-1', 'tag-2'])
    })

    it('findById: attaches empty array when no junction rows', async () => {
      const row = { id: 'e1', slug: 'art-1', status: 'published', title: 'Hello', created_at: 0, updated_at: 0 }
      const { db, batchMock } = makeMockDb({ firstResult: row })
      batchMock.mockResolvedValueOnce([{ results: [] }])

      const result = await new D1ContentRepository(db).findById(M2M_SEED, 'e1')
      expect(result.tags).toEqual([])
    })

    it('findMany: attaches multi-relation ids per entry', async () => {
      const rows = [
        { id: 'e1', slug: 'art-1', status: 'published', title: 'A', created_at: 0, updated_at: 0 },
        { id: 'e2', slug: 'art-2', status: 'published', title: 'B', created_at: 0, updated_at: 0 },
      ]
      const { db, batchMock } = makeMockDb()
      // Single batch: main select + count + one junction query per multi-relation branch
      batchMock.mockResolvedValueOnce([
        { results: rows },
        { results: [{ total: 2 }] },
        {
          results: [
            { parent_id: 'e1', target_id: 'tag-1' },
            { parent_id: 'e1', target_id: 'tag-2' },
            { parent_id: 'e2', target_id: 'tag-3' },
          ],
        },
      ])

      const result = await new D1ContentRepository(db).findMany(M2M_SEED, {})
      expect(result.items[0].tags).toEqual(['tag-1', 'tag-2'])
      expect(result.items[1].tags).toEqual(['tag-3'])
    })

    it('saveDraft: multi-relation values go to junction draft table', async () => {
      const { db, prepareMock, batchMock } = makeMockDb()
      batchMock.mockResolvedValue([{ results: [{ updated_at: 1 }] }])

      await new D1ContentRepository(db).saveDraft(M2M_SEED, 'e1', { tags: ['tag-1', 'tag-2'] })

      const sqls = prepareMock.mock.calls.map((c: any[]) => c[0] as string)
      expect(sqls.some(s => s.includes('rel_articles_tags_drafts'))).toBe(true)
      expect(batchMock).toHaveBeenCalled()
    })

    it('publishDraft: throws RelationTargetNotFoundError when draft multi-rel target missing', async () => {
      const draftRow = { entry_id: 'e1', title: 'Hello' }
      const { db, firstMock, batchMock } = makeMockDb()
      firstMock.mockResolvedValueOnce(draftRow)  // getDraft row
      batchMock.mockResolvedValueOnce([{ results: [{ target_id: 'missing-tag', found: 0 }] }])

      await expect(
        new D1ContentRepository(db).publishDraft(M2M_SEED, 'e1'),
      ).rejects.toBeInstanceOf(RelationTargetNotFoundError)
    })
  })

  // ─── repeater branches (Sprint 10) ───────────────────────────────────────────

  describe('repeater branches (Sprint 10)', () => {
    const REPEATER_SEED = {
      slug: 'faq',
      displayNameAlias: 'title',
      allowDrafts: true,
      branches: [
        { id: 'br_01', alias: 'title', type: 'text' },
        {
          id: 'br_02', alias: 'items', type: 'repeater',
          fields: [{ id: 'br_03', alias: 'question', type: 'text' }],
        },
      ],
    } as unknown as Seed

    it('findById: deserializes the repeater TEXT column into an array', async () => {
      const row = { id: 'e1', slug: 'p', status: 'published', title: 'T', items: '[{"question":"Why?"}]' }
      const { db } = makeMockDb({ firstResult: row })
      const result = await new D1ContentRepository(db).findById(REPEATER_SEED, 'e1')
      expect(result.items).toEqual([{ _id: 'row-0', question: 'Why?' }])
    })

    it('findById: deserializes a NULL repeater column into an empty array', async () => {
      const row = { id: 'e1', slug: 'p', status: 'published', title: 'T', items: null }
      const { db } = makeMockDb({ firstResult: row })
      const result = await new D1ContentRepository(db).findById(REPEATER_SEED, 'e1')
      expect(result.items).toEqual([])
    })

    it('create: serializes a repeater array to a JSON string for INSERT', async () => {
      const { db, bindMock } = makeMockDb({ firstResult: null }) // existsSlug → null
      await new D1ContentRepository(db).create(REPEATER_SEED, 'new-id', 'my-slug', 'draft', {
        title: 'Hello',
        items: [{ question: 'Why?' }],
      })
      const bound = bindMock.mock.calls.flat()
      expect(bound).toContain(JSON.stringify([{ question: 'Why?' }]))
    })

    it('update: serializes a repeater array to a JSON string for UPDATE', async () => {
      const { db, bindMock, runMock } = makeMockDb({ runChanges: 1 })
      runMock.mockResolvedValue({ success: true, meta: { changes: 1 } })
      await new D1ContentRepository(db).update(REPEATER_SEED, 'e1', { items: [{ question: 'Updated?' }] })
      const bound = bindMock.mock.calls.flat()
      expect(bound).toContain(JSON.stringify([{ question: 'Updated?' }]))
    })
  })

  // ─── lifecycle hooks ──────────────────────────────────────────────────────────

  describe('lifecycle hooks', () => {
    it('create: beforeCreate can transform the payload and afterCreate receives the final entry', async () => {
      const { db } = makeMockDb({ firstResult: null })
      const beforeCreate = vi.fn().mockResolvedValue({ title: 'Transformed' })
      const afterCreate = vi.fn().mockResolvedValue(undefined)

      await new D1ContentRepository(db, { beforeCreate, afterCreate }).create(
        SEED, 'id-1', 'slug-1', 'draft', { title: 'Original' }, { actor: { id: 'u1' } },
      )

      expect(beforeCreate).toHaveBeenCalledWith({ title: 'Original' }, expect.objectContaining({ seed: SEED, actor: { id: 'u1' } }))
      expect(afterCreate).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'id-1', slug: 'slug-1', status: 'draft', title: 'Transformed' }),
        expect.objectContaining({ seed: SEED }),
      )
    })

    it('create: beforeCreate returning void keeps the original payload', async () => {
      const { db, bindMock } = makeMockDb({ firstResult: null })
      const beforeCreate = vi.fn().mockResolvedValue(undefined)

      await new D1ContentRepository(db, { beforeCreate }).create(SEED, 'id-1', 'slug-1', 'draft', { title: 'Original' })

      const bound = bindMock.mock.calls.flat()
      expect(bound).toContain('Original')
    })

    it('update: beforeUpdate can transform the payload and afterUpdate receives the merged entry', async () => {
      const { db, runMock } = makeMockDb({ runChanges: 1 })
      runMock.mockResolvedValue({ success: true, meta: { changes: 1 } })
      const beforeUpdate = vi.fn().mockResolvedValue({ title: 'Transformed' })
      const afterUpdate = vi.fn().mockResolvedValue(undefined)

      await new D1ContentRepository(db, { beforeUpdate, afterUpdate }).update(
        SEED, 'id-1', { title: 'Original' }, 'published', { actor: { id: 'u1' } },
      )

      expect(beforeUpdate).toHaveBeenCalledWith('id-1', { title: 'Original' }, expect.objectContaining({ seed: SEED, actor: { id: 'u1' } }))
      expect(afterUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'id-1', title: 'Transformed', status: 'published' }),
        expect.objectContaining({ seed: SEED }),
      )
    })

    it('softDelete: beforeDelete and afterDelete are called around the soft deletion', async () => {
      const row = { id: 'e1', slug: 'p', status: 'published', title: 'T', body: null }
      const { db } = makeMockDb({ firstResult: row })
      const beforeDelete = vi.fn().mockResolvedValue(undefined)
      const afterDelete = vi.fn().mockResolvedValue(undefined)

      const result = await new D1ContentRepository(db, { beforeDelete, afterDelete }).softDelete(SEED, 'e1', { actor: { id: 'u1' } })

      expect(beforeDelete).toHaveBeenCalledWith('e1', expect.objectContaining({ seed: SEED, actor: { id: 'u1' } }))
      expect(afterDelete).toHaveBeenCalledWith('e1', expect.objectContaining({ seed: SEED }))
      expect(result.row.id).toBe('e1')
    })
  })

  describe('findExpiredByRetention', () => {
    it('returns an empty list without querying when the effective retention is 0', async () => {
      const { db, prepareMock } = makeMockDb()

      const ids = await new D1ContentRepository(db).findExpiredByRetention(SEED, 0, 2_000_000, 10)

      expect(ids).toEqual([])
      expect(prepareMock).not.toHaveBeenCalled()
    })

    it('binds now - days*86400 as the cutoff and the limit, oldest deletion first', async () => {
      const { db, prepareMock, bindMock, allMock } = makeMockDb({ allResults: [{ id: 'e1' }, { id: 'e2' }] })
      // The first read lists the tables declaring a reference: none here.
      allMock.mockResolvedValueOnce({ results: [] })

      const ids = await new D1ContentRepository(db).findExpiredByRetention(SEED, 14, 2_000_000, 10)

      expect(ids).toEqual(['e1', 'e2'])
      expect(bindMock).toHaveBeenCalledWith(2_000_000 - 14 * 86400, 10)
      expect(prepareMock.mock.lastCall?.[0]).toContain('ORDER BY deleted_at ASC')
    })
  })

  // ─── getFacets with tags branches ────────────────────────────────────────────

  describe('getFacets with tags branches', () => {
    it('returns distinct tag values for each tags branch', async () => {
      const { db } = makeMockDb({
        batchResults: [
          { results: [{ status: 'published', count: 2 }] },
          { results: [{ value: 'news' }, { value: 'tech' }] },
        ],
      })

      const result = await new D1ContentRepository(db).getFacets(TAGS_SEED)

      expect(result.statuses).toEqual({ published: 2 })
      expect(result.tagsByColumn).toEqual({ labels: ['news', 'tech'] })
    })

    it('wraps errors in RepositoryError', async () => {
      const { db, batchMock } = makeMockDb()
      batchMock.mockRejectedValueOnce(new Error('boom'))
      await expect(new D1ContentRepository(db).getFacets(SEED)).rejects.toThrow('getFacets')
    })
  })

  // ─── mutateField ──────────────────────────────────────────────────────────────

  describe('mutateField', () => {
    it('increments a numeric field and returns the new value', async () => {
      const { db, runMock, firstMock } = makeMockDb({ runChanges: 1 })
      runMock.mockResolvedValue({ success: true, meta: { changes: 1 } })
      firstMock.mockResolvedValue({ v: 5 })

      const result = await new D1ContentRepository(db).mutateField(
        NUMBER_SEED, 'p1', 'stock', { type: 'increment', value: 1 },
      )

      expect(result.newValue).toBe(5)
    })

    it('throws RepositoryError when fieldName is not a numeric branch', async () => {
      const { db } = makeMockDb()
      await expect(
        new D1ContentRepository(db).mutateField(NUMBER_SEED, 'p1', 'name', { type: 'increment', value: 1 }),
      ).rejects.toThrow('non e un campo numerico')
    })

    it('throws RepositoryError when the guard condition fails (no rows changed)', async () => {
      const { db, runMock } = makeMockDb({ runChanges: 0 })
      runMock.mockResolvedValue({ success: true, meta: { changes: 0 } })

      await expect(
        new D1ContentRepository(db).mutateField(NUMBER_SEED, 'p1', 'stock', { type: 'decrement', value: 100 }, { min: 0 }),
      ).rejects.toThrow('Operazione atomica fallita')
    })

    it('wraps unexpected D1 errors in RepositoryError', async () => {
      const { db, runMock } = makeMockDb()
      runMock.mockRejectedValue(new Error('D1 down'))
      await expect(
        new D1ContentRepository(db).mutateField(NUMBER_SEED, 'p1', 'stock', { type: 'increment', value: 1 }),
      ).rejects.toThrow('mutateField')
    })
  })

  // ─── runBatch ─────────────────────────────────────────────────────────────────

  describe('runBatch', () => {
    it('returns early when there are no operations', async () => {
      const { db, prepareMock, batchMock } = makeMockDb()
      await new D1ContentRepository(db).runBatch([])
      expect(prepareMock).not.toHaveBeenCalled()
      expect(batchMock).not.toHaveBeenCalled()
    })

    it('runs a single create operation with .run()', async () => {
      const { db, runMock, batchMock } = makeMockDb({ firstResult: null })
      await new D1ContentRepository(db).runBatch([
        { kind: 'create', seed: SEED, id: 'id-1', slug: 'slug-1', status: 'draft', data: { title: 'Hello' } },
      ])
      expect(runMock).toHaveBeenCalled()
      expect(batchMock).not.toHaveBeenCalled()
    })

    it('batches a create and an update operation together', async () => {
      const { db, batchMock, runMock } = makeMockDb({ runChanges: 1 })
      runMock.mockResolvedValue({ success: true, meta: { changes: 1 } })
      batchMock.mockResolvedValue([{}, {}])

      await new D1ContentRepository(db).runBatch([
        { kind: 'create', seed: SEED, id: 'id-1', slug: 'slug-1', status: 'draft', data: { title: 'Hello' } },
        { kind: 'update', seed: SEED, id: 'id-2', data: { title: 'Updated' } },
      ])

      expect(batchMock).toHaveBeenCalled()
    })

    it('runs a mutateField operation', async () => {
      const { db, runMock } = makeMockDb({ runChanges: 1 })
      runMock.mockResolvedValue({ success: true, meta: { changes: 1 } })

      await new D1ContentRepository(db).runBatch([
        { kind: 'mutateField', seed: NUMBER_SEED, id: 'p1', fieldName: 'stock', operation: { type: 'increment', value: 1 } },
      ])

      expect(runMock).toHaveBeenCalled()
    })

    it('throws RepositoryError when mutateField targets a non-numeric field', async () => {
      const { db } = makeMockDb()
      await expect(
        new D1ContentRepository(db).runBatch([
          { kind: 'mutateField', seed: NUMBER_SEED, id: 'p1', fieldName: 'name', operation: { type: 'increment', value: 1 } },
        ]),
      ).rejects.toThrow('non e un campo numerico')
    })

    it('wraps unexpected D1 errors in RepositoryError', async () => {
      const { db, runMock } = makeMockDb({ firstResult: null })
      runMock.mockRejectedValue(new Error('D1 down'))
      await expect(
        new D1ContentRepository(db).runBatch([
          { kind: 'create', seed: SEED, id: 'id-1', slug: 'slug-1', status: 'draft', data: { title: 'Hello' } },
        ]),
      ).rejects.toThrow('runBatch')
    })
  })

  // ─── bulkUpdate ───────────────────────────────────────────────────────────────

  describe('bulkUpdate', () => {
    it('applies a "set" field update and reports updated count', async () => {
      const { db, batchMock } = makeMockDb()
      batchMock.mockResolvedValue([{ meta: { changes: 1 } }])

      const result = await new D1ContentRepository(db).bulkUpdate(SEED, ['e1'], { title: { kind: 'set', value: 'New title' } })

      expect(result.updated).toBe(1)
      expect(result.failed).toEqual([])
    })

    it('applies multiple "set" field updates in correct order to avoid silent data corruption', async () => {
      const { db, batchMock, prepareMock, bindMock } = makeMockDb()
      batchMock.mockResolvedValue([{ meta: { changes: 1 } }])
      const clock = new FixedClock(1_700_000_200_000)

      const result = await new D1ContentRepository(db, undefined, undefined, undefined, undefined, clock).bulkUpdate(SEED, ['e1'], {
        title: { kind: 'set', value: 'New title' },
        body: { kind: 'set', value: 'New body' },
      })

      expect(result.updated).toBe(1)
      expect(result.failed).toEqual([])
      expect(prepareMock).toHaveBeenCalledWith('UPDATE content_posts SET updated_at = MAX(?, updated_at + 1), title = ?, body = ? WHERE id = ? AND deleted_at IS NULL')
      expect(bindMock).toHaveBeenCalledWith(1_700_000_200, 'New title', 'New body', 'e1')
    })

    // The bulk route refuses protected fields, so only the statement can show that the rule holds here too.
    it('sets the blind index to NULL when it clears an encrypted field', async () => {
      const seed = {
        slug: 'contacts',
        branches: [{ id: 'br_01', alias: 'email', type: 'text', policies: { classification: 'confidential' } }],
      } as unknown as Seed
      const { db, batchMock, prepareMock } = makeMockDb()
      batchMock.mockResolvedValue([{ meta: { changes: 1 } }])

      const result = await new D1ContentRepository(db).bulkUpdate(seed, ['e1'], { email: { kind: 'set', value: null } })

      expect(result.updated).toBe(1)
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('email = ?, email_bidx = ?'))
    })

    it('applies array_replace, array_add and array_remove junction updates', async () => {
      const { db, batchMock } = makeMockDb()
      batchMock.mockResolvedValue([{ meta: { changes: 1 } }])

      const result = await new D1ContentRepository(db).bulkUpdate(M2M_SEED, ['e1'], {
        tags: { kind: 'array_replace', value: ['t1', 't2'] },
      })
      expect(result.updated).toBe(1)

      const addResult = await new D1ContentRepository(db).bulkUpdate(M2M_SEED, ['e1'], {
        tags: { kind: 'array_add', value: ['t3'] },
      })
      expect(addResult.updated).toBe(1)

      const removeResult = await new D1ContentRepository(db).bulkUpdate(M2M_SEED, ['e1'], {
        tags: { kind: 'array_remove', value: ['t1'] },
      })
      expect(removeResult.updated).toBe(1)
    })

    it('reports not-found when an id matches no rows', async () => {
      const { db, batchMock } = makeMockDb()
      batchMock.mockResolvedValue([{ meta: { changes: 0 } }])

      const result = await new D1ContentRepository(db).bulkUpdate(SEED, ['missing'], { title: { kind: 'set', value: 'X' } })

      expect(result.updated).toBe(0)
      expect(result.failed).toEqual([{ id: 'missing', reason: 'not-found' }])
    })

    it('reports relation-target-not-found on FK constraint failures', async () => {
      const { db, batchMock } = makeMockDb()
      batchMock.mockRejectedValue(new Error('FOREIGN KEY constraint failed'))

      const result = await new D1ContentRepository(db).bulkUpdate(SEED, ['e1'], { title: { kind: 'set', value: 'X' } })

      expect(result.updated).toBe(0)
      expect(result.failed).toEqual([{ id: 'e1', reason: 'relation-target-not-found:e1' }])
    })

    it('logs an unexpected failure and reports it without the text of the database', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { db, batchMock } = makeMockDb()
      batchMock.mockRejectedValue(new Error('D1_ERROR: no such column: secret_col'))

      const result = await new D1ContentRepository(db).bulkUpdate(SEED, ['e1'], { title: { kind: 'set', value: 'X' } })

      expect(result.updated).toBe(0)
      expect(result.failed).toEqual([{ id: 'e1', reason: 'Database error' }])
      expect(JSON.stringify(logged.mock.calls.map(([context]) => context))).toContain('bulkUpdate(posts, e1)')
      logged.mockRestore()
    })

    it('processes ids in chunks of 50', async () => {
      const { db, batchMock } = makeMockDb()
      batchMock.mockResolvedValue([{ meta: { changes: 1 } }])

      const ids = Array.from({ length: 75 }, (_, i) => `e${i}`)
      const result = await new D1ContentRepository(db).bulkUpdate(SEED, ids, { title: { kind: 'set', value: 'X' } })

      expect(result.updated).toBe(75)
      expect(batchMock).toHaveBeenCalledTimes(75)
    })
  })

  // ─── findPendingDrafts ────────────────────────────────────────────────────────

  describe('findPendingDrafts', () => {
    it('returns an empty array when no seeds are provided', async () => {
      const { db, prepareMock } = makeMockDb()
      const result = await new D1ContentRepository(db).findPendingDrafts([])
      expect(result).toEqual([])
      expect(prepareMock).not.toHaveBeenCalled()
    })

    it('maps rows into DraftSummary objects', async () => {
      const { db, allMock } = makeMockDb()
      allMock.mockResolvedValue({
        results: [
          { seedSlug: 'posts', id: 'e1', updatedAt: 1000, title: 'Hello', hasChanges: 1, lastName: 'Jane', lastEmail: 'jane@test.com' },
          { seedSlug: 'posts', id: 'e2', updatedAt: 900, title: null, hasChanges: 0, lastName: null, lastEmail: null },
        ],
      })

      const result = await new D1ContentRepository(db).findPendingDrafts([{ ...SEED, labelPlural: 'Posts' }])

      expect(result).toHaveLength(2)
      expect(result[0]).toEqual({
        id: 'e1', seedSlug: 'posts', seedLabel: 'Posts', title: 'Hello', updatedAt: 1000,
        hasPendingChanges: true,
        lastModifiedBy: { name: 'Jane', email: 'jane@test.com' },
      })
      // Falls back to id when title is missing/blank
      expect(result[1].title).toBe('e2')
      expect(result[1].hasPendingChanges).toBe(false)
      expect(result[1].lastModifiedBy).toEqual({ name: null, email: '' })
    })

    it('wraps errors in RepositoryError', async () => {
      const { db, allMock } = makeMockDb()
      allMock.mockRejectedValue(new Error('boom'))
      await expect(new D1ContentRepository(db).findPendingDrafts([SEED])).rejects.toThrow('findPendingDrafts')
    })

    it('falls back to COALESCE(l.slug, d.entry_id) when displayNameAlias is not a scalar branch', async () => {
      const { db, prepareMock, allMock } = makeMockDb()
      allMock.mockResolvedValue({ results: [] })

      const BAD_SEED = {
        slug: 'pages',
        displayNameAlias: 'nonexistent',
        allowDrafts: true,
        branches: [
          { id: 'br_01', alias: 'content', type: 'text' },
          { id: 'br_02', alias: 'tags', type: 'relation', multiple: true, targetSeed: 'tags' }
        ],
      } as unknown as Seed

      await new D1ContentRepository(db).findPendingDrafts([BAD_SEED])

      expect(prepareMock).toHaveBeenCalled()
      const sql = prepareMock.mock.calls[0][0]
      expect(sql).toContain('COALESCE(l.slug, d.entry_id, l.id) AS title')
      expect(sql).not.toContain('nonexistent')
    })
  })

  // ─── publishDraft with single relation validation ────────────────────────────

  describe('publishDraft with single relation validation', () => {
    it('publishes when the single-relation target exists', async () => {
      const draftRow = { entry_id: 'e1', title: 'Draft', author: 'author-1' }
      const { db, firstMock, batchMock } = makeMockDb()
      firstMock.mockResolvedValueOnce(draftRow)
      batchMock
        .mockResolvedValueOnce([{ results: [{ 1: 1 }] }]) // author exists
        .mockResolvedValueOnce([{}, { meta: { changes: 1 } }])

      await new D1ContentRepository(db).publishDraft(SREL_SEED, 'e1')

      // One batch for the target checks, one for the publish itself.
      expect(batchMock).toHaveBeenCalledTimes(2)
    })

    it('throws RelationTargetNotFoundError when the single-relation target is missing', async () => {
      const draftRow = { entry_id: 'e1', title: 'Draft', author: 'missing-author' }
      const { db, firstMock, batchMock } = makeMockDb()
      firstMock.mockResolvedValueOnce(draftRow)
      batchMock.mockResolvedValueOnce([{ results: [] }]) // author missing

      await expect(
        new D1ContentRepository(db).publishDraft(SREL_SEED, 'e1'),
      ).rejects.toBeInstanceOf(RelationTargetNotFoundError)
    })

    it('skips validation for null single-relation values', async () => {
      const draftRow = { entry_id: 'e1', title: 'Draft', author: null }
      const { db, firstMock, batchMock } = makeMockDb()
      firstMock.mockResolvedValueOnce(draftRow)
      batchMock.mockResolvedValueOnce([{}, { meta: { changes: 1 } }])

      await new D1ContentRepository(db).publishDraft(SREL_SEED, 'e1')

      expect(batchMock).toHaveBeenCalledTimes(1)
    })
  })

  // ─── generic error mapping ────────────────────────────────────────────────────

  describe('generic error mapping', () => {
    it('findById wraps unexpected errors in RepositoryError', async () => {
      const { db, firstMock } = makeMockDb()
      firstMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).findById(SEED, 'e1')).rejects.toThrow('findById')
    })

    it('findBySlug wraps unexpected errors in RepositoryError', async () => {
      const { db, firstMock } = makeMockDb()
      firstMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).findBySlug(SEED, 'slug')).rejects.toThrow('findBySlug')
    })

    it('existsSlug wraps unexpected errors in RepositoryError', async () => {
      const { db, firstMock } = makeMockDb()
      firstMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).existsSlug(SEED, 'slug')).rejects.toThrow('existsSlug')
    })

    it('create wraps unexpected errors in RepositoryError', async () => {
      const { db, firstMock, runMock } = makeMockDb({ firstResult: null })
      runMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).create(SEED, 'id', 'slug', 'draft', { title: 'X' })).rejects.toThrow('create')
    })

    it('update wraps unexpected errors in RepositoryError', async () => {
      const { db, runMock } = makeMockDb()
      runMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).update(SEED, 'e1', { title: 'X' })).rejects.toThrow('update')
    })

    it('saveDraft wraps unexpected errors in RepositoryError', async () => {
      const { db, allMock } = makeMockDb()
      allMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).saveDraft(SEED, 'e1', { title: 'X' })).rejects.toThrow('saveDraft')
    })

    it('getDraft wraps unexpected errors in RepositoryError', async () => {
      const { db, firstMock } = makeMockDb()
      firstMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).getDraft(SEED, 'e1')).rejects.toThrow('getDraft')
    })

    it('hasDraft wraps unexpected errors in RepositoryError', async () => {
      const { db, firstMock } = makeMockDb()
      firstMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).hasDraft(SEED, 'e1')).rejects.toThrow('hasDraft')
    })

    it('deleteDraft wraps unexpected errors in RepositoryError', async () => {
      const { db, firstMock } = makeMockDb()
      firstMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).deleteDraft(SEED, 'e1')).rejects.toThrow('deleteDraft')
    })

    it('publishDraft wraps unexpected errors in RepositoryError', async () => {
      const { db, firstMock } = makeMockDb()
      firstMock.mockRejectedValue(new Error('D1 down'))
      await expect(new D1ContentRepository(db).publishDraft(SEED, 'e1')).rejects.toThrow('publishDraft')
    })
  })
})
