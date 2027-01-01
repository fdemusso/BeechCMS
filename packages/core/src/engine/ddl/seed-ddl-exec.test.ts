// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { planCreateSeed, planExtendSeed, planRenameBranch } from './seed-ddl.js'
import { readSqliteState } from './test-support/sqlite-state.js'
import type { Branch, Seed } from '../types.js'

const title: Branch = { id: 'br_01', alias: 'title', label: 'Title', type: 'text' }

function encrypted(alias: string, id = 'br_02'): Branch {
  return { id, alias, label: alias, type: 'text', policies: { classification: 'confidential' } }
}

function seedOf(branches: Branch[], allowDrafts = true): Seed {
  return { slug: 'articles', label: 'Articles', displayNameAlias: 'title', allowDrafts, branches }
}

function bootDb(seed: Seed): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  for (const statement of planCreateSeed(seed)) db.exec(statement)
  return db
}

function extend(db: DatabaseSync, seed: Seed, previous?: Seed): void {
  for (const statement of planExtendSeed(seed, readSqliteState(db, seed), previous).statements) db.exec(statement)
}

function columnsOf(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name)
}

function indexColumns(db: DatabaseSync, index: string): string[] {
  return (db.prepare(`PRAGMA index_info("${index}")`).all() as { name: string }[]).map(c => c.name)
}

describe('planExtendSeed — executed against SQLite', () => {
  it('creates the draft table of a seed that has drafts turned on', () => {
    const db = bootDb(seedOf([title], false))

    extend(db, seedOf([title, encrypted('secret')]))

    expect(columnsOf(db, 'content_articles_drafts')).toEqual(expect.arrayContaining(['title', 'secret', 'secret_bidx']))
  })

  it('adds the columns and the snapshot column a draft table is missing', () => {
    const seed = seedOf([title, { id: 'br_02', alias: 'done', label: 'Done', type: 'boolean' }])
    const db = bootDb(seedOf([title]))
    db.exec('ALTER TABLE content_articles_drafts DROP COLUMN live_snapshot_at')

    extend(db, seed)

    expect(columnsOf(db, 'content_articles_drafts')).toEqual(expect.arrayContaining(['done', 'live_snapshot_at']))
  })

  it('empties a blind index column left under the name of a new field', () => {
    const db = bootDb(seedOf([title]))
    db.exec('ALTER TABLE content_articles ADD COLUMN secret_bidx TEXT')
    db.exec(`INSERT INTO content_articles (id, slug, status, title, secret_bidx) VALUES ('a', 'a', 'draft', 't', 'old')`)

    extend(db, seedOf([title, encrypted('secret')]))

    expect(db.prepare('SELECT secret_bidx FROM content_articles').get()).toEqual({ secret_bidx: null })
  })

  it.each([
    ['next to its field', [encrypted('mail'), { id: 'br_03', alias: 'body', label: 'Body', type: 'text' }] as Branch[]],
    ['the only one of its kind', [encrypted('mail')]],
  ])('moves a blind index left under an old alias, %s', (_position, fields) => {
    const seed = seedOf([title, ...fields])
    const db = bootDb(seed)
    db.exec(`INSERT INTO content_articles (id, slug, status, title, mail, mail_bidx) VALUES ('a', 'a', 'draft', 't', 'x', 'hash')`)
    // What an earlier rename left: the field moved on, its blind index did not.
    const renamed = seedOf([title, ...fields.map(b => (b.alias === 'mail' ? { ...b, alias: 'email' } : b))])
    db.exec('ALTER TABLE content_articles RENAME COLUMN mail TO email')
    db.exec('ALTER TABLE content_articles_drafts RENAME COLUMN mail TO email')

    extend(db, renamed, renamed)

    expect(db.prepare('SELECT email_bidx FROM content_articles').get()).toEqual({ email_bidx: 'hash' })
    expect(columnsOf(db, 'content_articles')).not.toContain('mail_bidx')
    expect(columnsOf(db, 'content_articles_drafts')).toContain('email_bidx')
    expect(indexColumns(db, 'idx_articles:email_bidx')).toEqual(['email_bidx'])
  })
})

describe('planRenameBranch — executed against SQLite', () => {
  it('renames the field, its blind index and their index names', () => {
    const seed = seedOf([title, encrypted('mail')])
    const db = bootDb(seed)

    for (const statement of planRenameBranch(seed, 'mail', 'email', readSqliteState(db, seed))) db.exec(statement)

    expect(columnsOf(db, 'content_articles')).toEqual(expect.arrayContaining(['email', 'email_bidx']))
    expect(indexColumns(db, 'idx_articles:email_bidx')).toEqual(['email_bidx'])
  })

  it('renames a junction table with its indexes and revision triggers', () => {
    const tags: Branch = { id: 'br_02', alias: 'tags', label: 'Tags', type: 'relation', targetSeed: 'articles', multiple: true }
    const seed = seedOf([title, tags])
    const db = bootDb(seed)

    for (const statement of planRenameBranch(seed, 'tags', 'topics', readSqliteState(db, seed))) db.exec(statement)

    expect(indexColumns(db, 'idx_rel_articles_topics:parent')).toEqual(['parent_id'])
    const triggers = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'rel_articles_topics'`).all() as { name: string }[]
    expect(triggers.some(t => t.name.startsWith('rev_rel_articles_topics_'))).toBe(true)
  })
})
