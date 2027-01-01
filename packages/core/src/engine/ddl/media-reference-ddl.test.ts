// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import {
  MEDIA_REFERENCE_DIRTY_TABLE,
  generateMediaReferenceTables,
  generateMediaReferenceTriggers,
  mediaReferenceScope,
  mediaReferenceTriggerSentinel,
  seedSlugOfMediaReferenceScope,
} from './media-reference-ddl.js'
import { planCreateSeed, planExtendSeed } from './seed-ddl.js'
import type { Seed } from '../types.js'

const posts: Seed = {
  slug: 'posts',
  label: 'Posts',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'cover', label: 'Cover', type: 'file' },
  ],
}

function bootDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  for (const stmt of planCreateSeed(posts)) db.exec(stmt)
  return db
}

function marks(db: DatabaseSync): Array<{ scope: string; entry_id: string; seq: number }> {
  return db.prepare(`SELECT scope, entry_id, seq FROM ${MEDIA_REFERENCE_DIRTY_TABLE} ORDER BY entry_id`).all() as Array<{ scope: string; entry_id: string; seq: number }>
}

function insertPost(db: DatabaseSync, id: string): void {
  db.prepare('INSERT INTO content_posts (id, slug, status, title, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').run(id, `slug-${id}`, 'published', 'Hello')
}

describe('generateMediaReferenceTriggers', () => {
  it('marks an inserted entry of the live table for a recompute', () => {
    const db = bootDb()

    insertPost(db, 'p1')

    expect(marks(db)).toEqual([{ scope: 'seed:posts', entry_id: 'p1', seq: 1 }])
  })

  it('moves the mark of an entry forward on every later write, delete included', () => {
    // The recompute clears a mark only while its seq is unchanged, so a write landing during a recompute
    // must move it, or that write would never be recomputed.
    const db = bootDb()
    insertPost(db, 'p1')
    db.prepare(`UPDATE content_posts SET cover = 'x' WHERE id = 'p1'`).run()

    db.prepare(`DELETE FROM content_posts WHERE id = 'p1'`).run()

    expect(marks(db)).toEqual([{ scope: 'seed:posts', entry_id: 'p1', seq: 3 }])
  })

  it('leaves draft writes unmarked, because a draft never makes a file public', () => {
    const db = bootDb()
    insertPost(db, 'p1')
    db.prepare(`DELETE FROM ${MEDIA_REFERENCE_DIRTY_TABLE}`).run()

    db.prepare(`INSERT INTO content_posts_drafts (entry_id, title, cover) VALUES ('p1', 'Hello', 'x')`).run()

    expect(marks(db)).toEqual([])
  })
})

describe('plan wiring', () => {
  it('planCreateSeed creates the index tables before the triggers that name them', () => {
    const statements = planCreateSeed(posts)

    const tables = generateMediaReferenceTables().map((statement) => statements.indexOf(statement))
    const triggers = generateMediaReferenceTriggers(posts).map((statement) => statements.indexOf(statement))
    expect(Math.min(...tables, ...triggers)).toBeGreaterThan(-1)
    expect(Math.max(...tables)).toBeLessThan(Math.min(...triggers))
  })

  it('planExtendSeed re-emits the triggers so an existing seed gets them', () => {
    const { statements } = planExtendSeed(posts, {
      tables: new Map([['content_posts', new Set(['id', 'slug', 'status', 'title', 'cover', 'created_at', 'updated_at', 'deleted_at'])]]), indexes: [], foreignTables: new Set(), notNullColumns: new Set(), triggers: [],
    })

    expect(statements).toEqual(expect.arrayContaining([...generateMediaReferenceTables(), ...generateMediaReferenceTriggers(posts)]))
  })
})

describe('media reference scopes', () => {
  it('round-trips a seed slug through its scope and rejects any other scope', () => {
    expect(seedSlugOfMediaReferenceScope(mediaReferenceScope('posts'))).toBe('posts')
    expect(seedSlugOfMediaReferenceScope(mediaReferenceTriggerSentinel('abc'))).toBeNull()
  })

  it('names the schema fingerprint in the trigger sentinel, so a changed schema reinstalls the triggers', () => {
    expect(mediaReferenceTriggerSentinel('abc')).toBe('@triggers:v1:abc')
    expect(mediaReferenceTriggerSentinel('abc')).not.toBe(mediaReferenceTriggerSentinel('abd'))
  })
})
