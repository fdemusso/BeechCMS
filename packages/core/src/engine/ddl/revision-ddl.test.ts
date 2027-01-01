// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import {
  CONTENT_REVISION_TABLE,
  generateRevisionTable,
  generateRevisionTriggerDrops,
  generateRevisionTriggers,
  revisionTriggerSentinelScope,
  seedRevisionScope,
} from './revision-ddl.js'
import { planCreateSeed, planExtendSeed } from './seed-ddl.js'
import type { Seed } from '../types.js'

const posts: Seed = {
  slug: 'posts',
  label: 'Posts',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', policies: { search: true } },
    { id: 'br_02', alias: 'tags', label: 'Tags', type: 'relation', targetSeed: 'tags', multiple: true },
  ],
}

const tags: Seed = {
  slug: 'tags',
  label: 'Tags',
  displayNameAlias: 'name',
  branches: [{ id: 'br_01', alias: 'name', label: 'Name', type: 'text' }],
}

function bootDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON;')
  for (const seed of [tags, posts]) for (const stmt of planCreateSeed(seed)) db.exec(stmt)
  return db
}

function revisionOf(db: DatabaseSync, scope: string): number {
  const row = db.prepare(`SELECT revision FROM ${CONTENT_REVISION_TABLE} WHERE scope = ?`).get(scope) as { revision: number } | undefined
  return row?.revision ?? 0
}

function insertPost(db: DatabaseSync, id: string): void {
  db.prepare('INSERT INTO content_posts (id, slug, status, title, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').run(id, `slug-${id}`, 'published', 'Hello')
}

describe('generateRevisionTriggers', () => {
  it('emits insert, update and delete for the content table and for each multi-relation junction table', () => {
    const statements = generateRevisionTriggers(posts)

    const names = statements.map((statement) => /CREATE TRIGGER IF NOT EXISTS (\w+)/.exec(statement)?.[1])
    expect(names).toEqual([
      'rev_content_posts_insert',
      'rev_content_posts_update',
      'rev_content_posts_delete',
      'rev_rel_posts_tags_insert',
      'rev_rel_posts_tags_update',
      'rev_rel_posts_tags_delete',
    ])
  })

  it('emits nothing for draft mirror tables, which never reach a public read', () => {
    const statements = generateRevisionTriggers(posts)

    expect(statements.some((statement) => statement.includes('_drafts'))).toBe(false)
  })

  it('drops exactly the triggers it creates', () => {
    const created = generateRevisionTriggers(posts).map((statement) => /CREATE TRIGGER IF NOT EXISTS (\w+)/.exec(statement)?.[1])

    const dropped = generateRevisionTriggerDrops(posts).map((statement) => /DROP TRIGGER IF EXISTS (\w+);/.exec(statement)?.[1])

    expect(dropped).toEqual(created)
  })
})

describe('revision triggers — executed against SQLite', () => {
  it('an insert creates the seed revision at 1', () => {
    const db = bootDb()

    insertPost(db, 'p1')

    expect(revisionOf(db, seedRevisionScope('posts'))).toBe(1)
  })

  it('an update, a soft delete and a hard delete each add one', () => {
    const db = bootDb()
    insertPost(db, 'p1')

    db.prepare("UPDATE content_posts SET title = 'Changed' WHERE id = 'p1'").run()
    db.prepare("UPDATE content_posts SET deleted_at = 5 WHERE id = 'p1'").run()
    db.prepare("DELETE FROM content_posts WHERE id = 'p1'").run()

    expect(revisionOf(db, seedRevisionScope('posts'))).toBe(4)
  })

  it('a write to a multi-relation junction table bumps the parent seed and not the target seed', () => {
    const db = bootDb()
    insertPost(db, 'p1')
    db.prepare("INSERT INTO content_tags (id, slug, status, name, created_at, updated_at) VALUES ('t1', 't1', 'published', 'x', 1, 1)").run()
    const before = revisionOf(db, seedRevisionScope('posts'))
    const tagsBefore = revisionOf(db, seedRevisionScope('tags'))

    db.prepare("INSERT INTO rel_posts_tags (parent_id, target_id, position) VALUES ('p1', 't1', 0)").run()

    expect(revisionOf(db, seedRevisionScope('posts'))).toBe(before + 1)
    expect(revisionOf(db, seedRevisionScope('tags'))).toBe(tagsBefore)
  })

  it('a cascade delete through the junction table bumps the parent seed', () => {
    const db = bootDb()
    insertPost(db, 'p1')
    db.prepare("INSERT INTO content_tags (id, slug, status, name, created_at, updated_at) VALUES ('t1', 't1', 'published', 'x', 1, 1)").run()
    db.prepare("INSERT INTO rel_posts_tags (parent_id, target_id, position) VALUES ('p1', 't1', 0)").run()
    const before = revisionOf(db, seedRevisionScope('posts'))

    db.prepare("DELETE FROM content_tags WHERE id = 't1'").run()

    expect(revisionOf(db, seedRevisionScope('posts'))).toBeGreaterThan(before)
  })

  it('a write to one seed leaves another seed revision untouched', () => {
    const db = bootDb()

    insertPost(db, 'p1')

    expect(revisionOf(db, seedRevisionScope('tags'))).toBe(0)
  })

  it('a rolled back write leaves the revision untouched', () => {
    const db = bootDb()
    insertPost(db, 'p1')
    const before = revisionOf(db, seedRevisionScope('posts'))

    db.exec('BEGIN')
    db.prepare("UPDATE content_posts SET title = 'Changed' WHERE id = 'p1'").run()
    db.exec('ROLLBACK')

    expect(revisionOf(db, seedRevisionScope('posts'))).toBe(before)
  })

  it('re-running the idempotent plan does not install a second trigger', () => {
    const db = bootDb()
    for (const statement of generateRevisionTriggers(posts)) db.exec(statement)

    insertPost(db, 'p1')

    expect(revisionOf(db, seedRevisionScope('posts'))).toBe(1)
  })
})

describe('plan wiring', () => {
  it('planCreateSeed ends with the revisions table and then the triggers, after every table they name', () => {
    const statements = planCreateSeed(posts)

    const tail = statements.slice(-7)
    expect(tail).toEqual([generateRevisionTable(), ...generateRevisionTriggers(posts)])
  })

  it('planExtendSeed re-emits the triggers so an existing seed gets them', () => {
    const { statements } = planExtendSeed(posts, { tables: new Map([['content_posts', new Set(['id', 'slug', 'status', 'title', 'created_at', 'updated_at', 'deleted_at'])]]), indexes: [], foreignTables: new Set(), notNullColumns: new Set(), triggers: [] })

    expect(statements).toEqual(expect.arrayContaining([generateRevisionTable(), ...generateRevisionTriggers(posts)]))
  })
})

describe('revisionTriggerSentinelScope', () => {
  it('names the schema fingerprint and the trigger version, so a changed schema reinstalls the triggers', () => {
    expect(revisionTriggerSentinelScope('abc')).toBe('@triggers:v1:abc')
    expect(revisionTriggerSentinelScope('abc')).not.toBe(revisionTriggerSentinelScope('abd'))
  })
})
