// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { generateFtsTriggers } from './ddl.js'
import { planCreateSeed, planExtendSeed } from './seed-ddl.js'
import type { Seed } from '../types.js'
import type { SeedPhysicalState } from './physical-state.js'

/** Physical state holding only what a test says exists. */
function stateOf(seed: Seed, columns: string[], draftColumns?: string[], ftsColumns?: string[]): SeedPhysicalState {
  const tables = new Map([[`content_${seed.slug}`, new Set(columns)]])
  if (draftColumns) tables.set(`content_${seed.slug}_drafts`, new Set(draftColumns))
  if (ftsColumns) tables.set(`fts_${seed.slug}`, new Set(ftsColumns))
  const triggers = ftsColumns
    ? generateFtsTriggers(seed).map(sql => ({ name: '', sql: sql.replace('IF NOT EXISTS ', '').replace(/;$/, '') }))
    : []
  return { tables, indexes: [], foreignTables: new Set(), notNullColumns: new Set(), triggers }
}

const fullSeed: Seed = {
  slug: 'posts',
  label: 'Posts',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', policies: { search: true } },
    { id: 'br_02', alias: 'body', label: 'Body', type: 'richtext', policies: { search: true } },
    { id: 'br_03', alias: 'tags', label: 'Tags', type: 'relation', targetSeed: 'tags', multiple: true },
  ],
}

describe('planCreateSeed', () => {
  it('includes CREATE TABLE for the seed', () => {
    const stmts = planCreateSeed(fullSeed)
    expect(stmts.some(s => s.includes('CREATE TABLE IF NOT EXISTS content_posts'))).toBe(true)
  })

  it('includes draft table when allowDrafts=true', () => {
    const stmts = planCreateSeed(fullSeed)
    expect(stmts.some(s => s.includes('content_posts_drafts'))).toBe(true)
  })

  it('includes FTS table for searchable text/richtext branches', () => {
    const stmts = planCreateSeed(fullSeed)
    expect(stmts.some(s => s.includes('fts_posts') || s.includes('USING fts5'))).toBe(true)
  })

  it('includes FTS triggers', () => {
    const stmts = planCreateSeed(fullSeed)
    // FTS triggers: at least insert, update, delete
    const triggerCount = stmts.filter(s => s.toUpperCase().includes('CREATE TRIGGER')).length
    expect(triggerCount).toBeGreaterThanOrEqual(3)
  })

  it('includes junction table for multi-relation branch', () => {
    const stmts = planCreateSeed(fullSeed)
    expect(stmts.some(s => s.includes('rel_posts_tags'))).toBe(true)
  })

  it('includes vector table when indexable search branches exist', () => {
    const stmts = planCreateSeed(fullSeed)
    expect(stmts.some(s => s.includes('CREATE TABLE IF NOT EXISTS vector_posts'))).toBe(true)
  })

  it('omits vector table when no indexable search branches exist', () => {
    const minimal: Seed = {
      slug: 'stats',
      label: 'Stats',
      displayNameAlias: 'count',
      branches: [{ id: 'br_01', alias: 'count', label: 'Count', type: 'number' }],
    }
    const stmts = planCreateSeed(minimal)
    expect(stmts.some(s => s.includes('vector_stats'))).toBe(false)
  })

  it('order: CREATE TABLE before draft table', () => {
    const stmts = planCreateSeed(fullSeed)
    const mainIdx = stmts.findIndex(s => s.includes('CREATE TABLE IF NOT EXISTS content_posts') && !s.includes('drafts'))
    const draftIdx = stmts.findIndex(s => s.includes('content_posts_drafts'))
    expect(mainIdx).toBeLessThan(draftIdx)
  })

  it('no DROP or RENAME statements', () => {
    const stmts = planCreateSeed(fullSeed)
    for (const s of stmts) {
      expect(s.toUpperCase()).not.toMatch(/DROP (TABLE|COLUMN)/)
      expect(s.toUpperCase()).not.toContain('RENAME ')
    }
  })
})

describe('planExtendSeed', () => {
  const existing = ['title', 'body', 'deleted_at']

  it('returns ADD COLUMN for new non-relation branch', () => {
    const seed: Seed = {
      slug: 'posts',
      label: 'Posts',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
        { id: 'br_02', alias: 'body', label: 'Body', type: 'text' },
        { id: 'br_03', alias: 'summary', label: 'Summary', type: 'text' },
      ],
    }
    const { statements } = planExtendSeed(seed, stateOf(seed, existing))
    const addCols = statements.filter(s => s.toUpperCase().includes('ADD COLUMN'))
    expect(addCols).toHaveLength(1)
    expect(addCols[0]).toContain('summary')
  })

  it('ftsRebuildNeeded=true when new searchable text branch added', () => {
    const seed: Seed = {
      slug: 'posts',
      label: 'Posts',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
        { id: 'br_02', alias: 'newfield', label: 'New', type: 'text', policies: { search: true } },
      ],
    }
    const { ftsRebuildNeeded } = planExtendSeed(seed, stateOf(seed, ['title'], undefined, ['entry_id', 'title']))
    expect(ftsRebuildNeeded).toBe(true)
  })

  it('ftsRebuildNeeded=false when new branch is not searchable', () => {
    const seed: Seed = {
      slug: 'posts',
      label: 'Posts',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
        { id: 'br_02', alias: 'count', label: 'Count', type: 'number' },
      ],
    }
    const { ftsRebuildNeeded } = planExtendSeed(seed, stateOf(seed, ['title'], undefined, ['entry_id', 'title']))
    expect(ftsRebuildNeeded).toBe(false)
  })

  it('includes junction CREATE TABLE for new multi-relation branch', () => {
    const seed: Seed = {
      slug: 'posts',
      label: 'Posts',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
        { id: 'br_02', alias: 'cats', label: 'Categories', type: 'relation', targetSeed: 'cats', multiple: true },
      ],
    }
    const { statements } = planExtendSeed(seed, stateOf(seed, ['title']))
    expect(statements.some(s => s.includes('rel_posts_cats'))).toBe(true)
  })

  it('returns one additive ADD COLUMN for a new repeater branch, no index/fts/junction', () => {
    const seed: Seed = {
      slug: 'posts',
      label: 'Posts',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
        {
          id: 'br_02', alias: 'items', label: 'Items', type: 'repeater',
          fields: [{ id: 'br_03', alias: 'question', label: 'Question', type: 'text' }],
        },
      ],
    }
    const { statements, ftsRebuildNeeded } = planExtendSeed(seed, stateOf(seed, ['title', 'deleted_at'], undefined, ['entry_id', 'title']))
    const addCols = statements.filter(s => s.toUpperCase().includes('ADD COLUMN'))
    expect(addCols).toEqual(['ALTER TABLE content_posts ADD COLUMN items TEXT;'])
    expect(statements.some(s => s.includes('idx_posts_items'))).toBe(false)
    expect(statements.some(s => s.includes('rel_posts_items'))).toBe(false)
    expect(ftsRebuildNeeded).toBe(false)
  })

  it('skips existing columns', () => {
    const seed: Seed = {
      slug: 'posts',
      label: 'Posts',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
        { id: 'br_02', alias: 'body', label: 'Body', type: 'text' },
      ],
    }
    const { statements } = planExtendSeed(seed, stateOf(seed, ['title', 'body', 'deleted_at']))
    expect(statements.filter(s => s.toUpperCase().includes('ADD COLUMN'))).toHaveLength(0)
    expect(statements.some(s => s.includes('CREATE TABLE IF NOT EXISTS vector_posts'))).toBe(true)
  })

  it('drops or renames no table and no column', () => {
    const seed: Seed = {
      slug: 'posts',
      label: 'Posts',
      displayNameAlias: 'title',
      branches: [{ id: 'br_01', alias: 'newthing', label: 'New', type: 'text' }],
    }
    const { statements } = planExtendSeed(seed, stateOf(seed, []))
    for (const s of statements) {
      expect(s.toUpperCase()).not.toMatch(/DROP (TABLE|COLUMN)/)
      expect(s.toUpperCase()).not.toContain('RENAME ')
    }
  })

  describe('live_snapshot_at (draft-table system column)', () => {
    const draftSeed: Seed = {
      slug: 'articles',
      label: 'Articles',
      displayNameAlias: 'title',
      allowDrafts: true,
      branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }],
    }

    it('adds live_snapshot_at when the draft table lacks it', () => {
      const plan = planExtendSeed(draftSeed, stateOf(draftSeed, ['id', 'title'], ['entry_id', 'title']))

      expect(plan.statements).toContain(
        'ALTER TABLE content_articles_drafts ADD COLUMN live_snapshot_at INTEGER;',
      )
    })

    it('omits the ALTER when the draft table already carries the column', () => {
      const plan = planExtendSeed(draftSeed, stateOf(draftSeed, ['id', 'title'], ['entry_id', 'title', 'live_snapshot_at']))

      expect(plan.statements).not.toContain(
        'ALTER TABLE content_articles_drafts ADD COLUMN live_snapshot_at INTEGER;',
      )
    })

    // ADD COLUMN is not idempotent and execDdl aborts the whole batch on the first failure, so a
    // draft table that does not exist must never be altered.
    it('omits the ALTER when there is no draft table', () => {
      const plan = planExtendSeed(draftSeed, stateOf(draftSeed, ['id', 'title']))

      expect(plan.statements).not.toContain(
        'ALTER TABLE content_articles_drafts ADD COLUMN live_snapshot_at INTEGER;',
      )
    })

    it('never emits the ALTER for a seed with allowDrafts=false', () => {
      const noDraftSeed: Seed = { ...draftSeed, allowDrafts: false }

      const plan = planExtendSeed(noDraftSeed, stateOf(noDraftSeed, ['id', 'title'], ['entry_id', 'title']))

      expect(plan.statements).not.toContain(
        'ALTER TABLE content_articles_drafts ADD COLUMN live_snapshot_at INTEGER;',
      )
    })
  })

  describe('deleted_at', () => {
    const softDeleteSeed: Seed = {
      slug: 'posts',
      label: 'Posts',
      displayNameAlias: 'title',
      branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }],
    }

    it('emits the enable statements once when deleted_at is absent, with no flag on the seed', () => {
      const { statements } = planExtendSeed(softDeleteSeed, stateOf(softDeleteSeed, ['title']))
      const alters = statements.filter(s => s.includes('ADD COLUMN deleted_at'))
      expect(alters).toHaveLength(1)
      expect(statements.some(s => s.includes('idx_posts:deleted_at'))).toBe(true)
      expect(statements.some(s => s.includes('uq_posts:slug'))).toBe(true)
    })

    it('emits no ADD COLUMN deleted_at when the column already exists', () => {
      const { statements } = planExtendSeed(softDeleteSeed, stateOf(softDeleteSeed, ['title', 'deleted_at']))
      expect(statements.some(s => s.includes('ADD COLUMN deleted_at'))).toBe(false)
    })
  })
})
