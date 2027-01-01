// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Names the engine builds from slugs and aliases, executed against SQLite: what one definition does must never
 * reach a table, a column or an index of another.
 */

import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { generateDropColumn, generateDropTable } from './ddl.js'
import { findPhysicalCollisions, findTableCollisions } from './name-collisions.js'
import { planCreateSeed, planExtendSeed, planFtsRebuild, planRenameBranch } from './seed-ddl.js'
import { readSqliteState } from './test-support/sqlite-state.js'
import type { Branch, Seed } from '../types.js'

function text(alias: string, extra: Partial<Branch> = {}): Branch {
  return { id: `br_${alias.replaceAll('_', '')}`, alias, label: alias, type: 'text', ...extra }
}

function relation(alias: string): Branch {
  return text(alias, { type: 'relation', targetSeed: 'p', multiple: true })
}

const UNSEARCHED: Partial<Branch> = { policies: { search: false } }

function seedOf(slug: string, branches: Branch[] = [], extra: Partial<Seed> = {}): Seed {
  return { slug, label: slug, displayNameAlias: 'title', branches: [text('title'), ...branches], ...extra }
}

function run(db: DatabaseSync, statements: string[]): void {
  for (const statement of statements) db.exec(statement)
}

function bootDb(...seeds: Seed[]): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  for (const seed of seeds) run(db, planCreateSeed(seed))
  return db
}

function columnsOf(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name)
}

function indexesOf(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA index_list(${table})`).all() as { name: string; origin: string }[])
    .filter(index => index.origin === 'c').map(index => index.name).sort()
}

function insert(db: DatabaseSync, table: string, id: string, slug = id): void {
  db.exec(`INSERT INTO ${table} (id, slug, title) VALUES ('${id}', '${slug}', 'hello')`)
}

/** Turns the indexes of a seed into the ones versions up to 0.13 made, in the order they made them. */
function useFormerIndexNames(db: DatabaseSync, slug: string, columns: string[]): void {
  const table = `content_${slug}`
  for (const name of indexesOf(db, table)) db.exec(`DROP INDEX "${name}"`)
  for (const column of ['status', 'created_at', ...columns, 'deleted_at']) {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_${slug}_${column} ON ${table}(${column})`)
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${slug}_slug_active ON ${table}(slug) WHERE deleted_at IS NULL`)
}

describe('unique slugs — executed against SQLite', () => {
  it.each([
    ['a field called slug_active', [seedOf('post', [text('slug_active')])]],
    ['a type post_slug with a field active', [seedOf('post_slug', [text('active')]), seedOf('post')]],
  ])('are enforced next to %s', (_case, seeds) => {
    const db = bootDb(...seeds)
    insert(db, 'content_post', 'a', 'same')

    const insertTwin = () => insert(db, 'content_post', 'b', 'same')

    expect(insertTwin).toThrow(/UNIQUE constraint failed: content_post\.slug/)
  })

  it('are enforced again after a save, on a database whose index was skipped', () => {
    const seed = seedOf('post', [text('slug_active')])
    const db = bootDb(seed)
    useFormerIndexNames(db, 'post', ['title', 'slug_active'])
    expect(() => { insert(db, 'content_post', 'a', 'same'); insert(db, 'content_post', 'b', 'same') }).not.toThrow()
    db.exec(`DELETE FROM content_post WHERE id = 'b'`)

    run(db, planExtendSeed(seed, readSqliteState(db, seed), seed).statements)

    expect(() => insert(db, 'content_post', 'b', 'same')).toThrow(/UNIQUE constraint failed/)
    expect(indexesOf(db, 'content_post')).toEqual(indexesOf(bootDb(seed), 'content_post'))
  })

  it('keep the index of `post` when `post_slug` is saved with an encrypted field active', () => {
    const post = seedOf('post')
    const other = seedOf('post_slug', [text('active', { policies: { classification: 'confidential' } })])
    const db = bootDb(post, other)
    useFormerIndexNames(db, 'post', ['title'])

    run(db, planExtendSeed(other, readSqliteState(db, other), other).statements)

    expect(indexesOf(db, 'content_post')).toContain('idx_post_slug_active')
  })
})

describe('index names of earlier versions — executed against SQLite', () => {
  it('a junction table keeps one index per side after a save', () => {
    const seed = seedOf('p', [relation('tags')])
    const db = bootDb(seed)
    for (const name of indexesOf(db, 'rel_p_tags')) db.exec(`DROP INDEX "${name}"`)
    db.exec('CREATE INDEX idx_rel_p_tags_parent ON rel_p_tags(parent_id)')
    db.exec('CREATE INDEX idx_rel_p_tags_target ON rel_p_tags(target_id)')

    run(db, planExtendSeed(seed, readSqliteState(db, seed), seed).statements)

    expect(indexesOf(db, 'rel_p_tags')).toEqual(['idx_rel_p_tags:parent', 'idx_rel_p_tags:target'])
  })

  it('an index added by hand survives a save', () => {
    const seed = seedOf('p', [text('notes', { policies: { filter: false } })])
    const db = bootDb(seed)
    db.exec('CREATE INDEX by_notes ON content_p(notes)')
    db.exec('CREATE INDEX idx_p_title_status ON content_p(title, status)')

    run(db, planExtendSeed(seed, readSqliteState(db, seed), seed).statements)

    expect(indexesOf(db, 'content_p')).toEqual(expect.arrayContaining(['by_notes', 'idx_p_title_status']))
  })
})

describe('types that share a table name — executed against SQLite', () => {
  it.each([
    ['without drafts', seedOf('p')],
    ['with drafts, on a database where both already exist', seedOf('p', [], { allowDrafts: true })],
  ])('deleting p %s leaves p_drafts as it was', (_case, p) => {
    const db = bootDb(seedOf('p_drafts'), p)
    insert(db, 'content_p_drafts', 'a')

    run(db, generateDropTable(p, readSqliteState(db, p)))

    expect(db.prepare('SELECT id FROM content_p_drafts').all()).toEqual([{ id: 'a' }])
    expect(columnsOf(db, 'content_p')).toEqual([])
  })

  it('deleting p drops the drafts table left from when it had drafts', () => {
    const db = bootDb(seedOf('p', [], { allowDrafts: true }))
    const p = seedOf('p')

    run(db, generateDropTable(p, readSqliteState(db, p)))

    expect(columnsOf(db, 'content_p_drafts')).toEqual([])
  })

  it('dropping a field of p leaves the field of p_drafts with the same alias', () => {
    const p = seedOf('p', [text('note', UNSEARCHED)])
    const db = bootDb(seedOf('p_drafts', [text('note', UNSEARCHED)]), p)

    run(db, generateDropColumn(p, 'note', readSqliteState(db, p)))

    expect(columnsOf(db, 'content_p')).not.toContain('note')
    expect(columnsOf(db, 'content_p_drafts')).toContain('note')
  })

  it.each([
    ['deleting it', (seed: Seed, db: DatabaseSync) => generateDropTable(seed, readSqliteState(db, seed))],
    ['rebuilding its search', (seed: Seed, db: DatabaseSync) => planFtsRebuild(seed, readSqliteState(db, seed))],
  ])('a type p_data without search leaves the search index of p working: %s', (_case, plan) => {
    const pData: Seed = { ...seedOf('p_data'), branches: [text('title', UNSEARCHED)] }
    const db = bootDb(seedOf('p'), pData)
    insert(db, 'content_p', 'a')

    run(db, plan(pData, db))
    insert(db, 'content_p', 'b')

    expect(db.prepare(`SELECT entry_id FROM fts_p WHERE fts_p MATCH 'hello'`).all()).toHaveLength(2)
  })

  it('a type p_data without search needs no rebuild', () => {
    const pData: Seed = { ...seedOf('p_data'), branches: [text('title', UNSEARCHED)] }
    const db = bootDb(seedOf('p'), pData)

    const plan = planExtendSeed(pData, readSqliteState(db, pData), pData)

    expect(plan.ftsRebuildNeeded).toBe(false)
  })
})

describe('relations b and b_drafts of one type — executed against SQLite', () => {
  const pair = seedOf('p', [relation('b_drafts'), relation('b')], { allowDrafts: true })

  function bootPair(): DatabaseSync {
    const db = bootDb(pair)
    insert(db, 'content_p', 'a')
    db.exec(`INSERT INTO rel_p_b_drafts (parent_id, target_id) VALUES ('a', 'a')`)
    return db
  }

  it('dropping b keeps the rows of b_drafts', () => {
    const db = bootPair()

    run(db, generateDropColumn(pair, 'b', readSqliteState(db, pair)))

    expect(columnsOf(db, 'rel_p_b')).toEqual([])
    expect(db.prepare('SELECT target_id FROM rel_p_b_drafts').all()).toEqual([{ target_id: 'a' }])
  })

  it('renaming b keeps the rows of b_drafts and gives b a drafts table', () => {
    const db = bootPair()

    run(db, planRenameBranch(pair, 'b', 'c', readSqliteState(db, pair)))

    expect(db.prepare('SELECT target_id FROM rel_p_b_drafts').all()).toEqual([{ target_id: 'a' }])
    expect(columnsOf(db, 'rel_p_c')).toContain('parent_id')
    expect(columnsOf(db, 'rel_p_c_drafts')).toContain('entry_id')
  })

  it.each([
    ['dropping', (db: DatabaseSync) => generateDropColumn(pair, 'b_drafts', readSqliteState(db, pair))],
    ['renaming', (db: DatabaseSync) => planRenameBranch(pair, 'b_drafts', 'c', readSqliteState(db, pair))],
  ])('%s b_drafts gives b the drafts table it never had', (_case, plan) => {
    const db = bootPair()

    run(db, plan(db))

    expect(columnsOf(db, 'rel_p_b_drafts')).toEqual(['entry_id', 'target_id', 'position'])
  })
})

describe('a field that shares the blind index column of another — executed against SQLite', () => {
  const pair = seedOf('p', [text('email', { policies: { classification: 'confidential' } }), text('email_bidx')])

  // The pair cannot be created any more; the table is the one it left behind.
  function bootPair(): DatabaseSync {
    return bootDb({ ...pair, branches: pair.branches.filter(b => b.alias !== 'email_bidx') })
  }

  it.each([
    ['dropped', (db: DatabaseSync) => generateDropColumn(pair, 'email_bidx', readSqliteState(db, pair)), ['email_bidx']],
    ['renamed', (db: DatabaseSync) => planRenameBranch(pair, 'email_bidx', 'note', readSqliteState(db, pair)), ['email_bidx', 'note']],
  ])('leaves an empty, indexed column behind when it is %s', (_case, plan, expected) => {
    const db = bootPair()
    db.exec(`INSERT INTO content_p (id, slug, email_bidx) VALUES ('a', 'a', 'typed by a user')`)

    run(db, plan(db))

    expect(columnsOf(db, 'content_p')).toEqual(expect.arrayContaining(expected))
    expect(db.prepare('SELECT email_bidx FROM content_p').get()).toEqual({ email_bidx: null })
    expect(indexesOf(db, 'content_p')).toContain('idx_p:email_bidx')
  })
})

describe('planRenameBranch — letter case only, executed against SQLite', () => {
  it.each([
    ['a field', 'title', 'tItle'],
    ['a relation', 'tags', 'tAgs'],
  ])('renames %s and keeps its data', (_case, from, to) => {
    const seed = seedOf('p', [relation('tags')], { allowDrafts: true })
    const db = bootDb(seed)
    insert(db, 'content_p', 'a')
    db.exec(`INSERT INTO rel_p_tags (parent_id, target_id) VALUES ('a', 'a')`)

    const statements = planRenameBranch(seed, from, to, readSqliteState(db, seed))
    run(db, statements)

    expect(db.prepare('SELECT title FROM content_p').get()).toBeDefined()
    expect(db.prepare('SELECT COUNT(*) AS n FROM rel_p_tags').get()).toEqual({ n: 1 })
  })
})

describe('findTableCollisions', () => {
  const drafts = { allowDrafts: true }

  it.each<[string, Seed[], string[]]>([
    ['drafts of p and type p_drafts', [seedOf('p', [], drafts), seedOf('p_drafts')], ['p', 'p_drafts']],
    ['search of p and search of p_data', [seedOf('p'), seedOf('p_data')], ['p', 'p_data']],
    ['search of p and search of p_config', [seedOf('p'), seedOf('p_config')], ['p', 'p_config']],
    ['relations b and b_drafts', [seedOf('p', [relation('b'), relation('b_drafts')], drafts)], ['p']],
    ['relations p.a_b and p_a.b', [seedOf('p', [relation('a_b')]), seedOf('p_a', [relation('b')])], ['p', 'p_a']],
    ['drafts of p.b and relation p_b.drafts', [seedOf('p', [relation('b')], drafts), seedOf('p_b', [relation('drafts')])], ['p', 'p_b']],
    ['relations that differ in case', [seedOf('p', [relation('a_B')]), seedOf('p_a', [relation('b')])], ['p', 'p_a']],
    ['a table of the platform', [seedOf('revisions')], ['revisions']],
    ['another table of the platform', [seedOf('event_log')], ['event_log']],
  ])('reports %s on every type involved', (_case, seeds, slugs) => {
    const collisions = findTableCollisions(seeds)

    expect([...collisions.keys()].sort()).toEqual(slugs)
  })

  it.each<[string, Seed[]]>([
    ['p without drafts next to p_drafts', [seedOf('p'), seedOf('p_drafts')]],
    ['p_drafts alone', [seedOf('p_drafts', [], drafts)]],
    ['p_data without search next to p', [seedOf('p'), { ...seedOf('p_data'), branches: [text('title', UNSEARCHED)] }]],
    ['relations b and b_drafts without drafts', [seedOf('p', [relation('b'), relation('b_drafts')])]],
    ['one type given twice', [seedOf('p'), seedOf('p')]],
  ])('accepts %s', (_case, seeds) => {
    const collisions = findTableCollisions(seeds)

    expect([...collisions]).toEqual([])
  })
})

describe('findPhysicalCollisions', () => {
  it('reports the drafts table of another type under the name of a new one', () => {
    const db = bootDb(seedOf('p', [], { allowDrafts: true }))
    const candidate = seedOf('p_drafts')

    const messages = findPhysicalCollisions(candidate, readSqliteState(db, candidate))

    expect(messages).toEqual([expect.stringContaining('content_p_drafts')])
  })

  it('reports a leftover column whose name differs from a new alias only in case', () => {
    const db = bootDb(seedOf('p', [text('price')]))
    const candidate = seedOf('p', [text('pRice')])

    const messages = findPhysicalCollisions(candidate, readSqliteState(db, candidate))

    expect(messages).toEqual([expect.stringContaining("'price'")])
  })

  it('accepts a type whose tables are its own', () => {
    const seed = seedOf('p', [relation('tags')], { allowDrafts: true })
    const db = bootDb(seed)

    const messages = findPhysicalCollisions(seed, readSqliteState(db, seed))

    expect(messages).toEqual([])
  })
})
