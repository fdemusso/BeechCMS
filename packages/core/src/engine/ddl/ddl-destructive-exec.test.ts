// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { generateDropColumn, generateRetypeColumn } from './ddl.js'
import { planCreateSeed, planExtendSeed, planFtsRebuild } from './seed-ddl.js'
import { readSqliteState } from './test-support/sqlite-state.js'
import type { Seed } from '../types.js'

const seed: Seed = {
  slug: 'articles',
  label: 'Articles',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', policies: { search: true } },
    { id: 'br_02', alias: 'price', label: 'Price', type: 'number' },
    { id: 'br_03', alias: 'notes', label: 'Notes', type: 'text', policies: { filter: false, search: false } },
  ],
}

function bootDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  for (const stmt of planCreateSeed(seed)) db.exec(stmt)
  return db
}

function columnsOf(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name)
}

describe('generateDropColumn — executed against SQLite', () => {
  it('drops an indexed column and its index', () => {
    const db = bootDb()
    for (const stmt of generateDropColumn(seed, 'price', readSqliteState(db, seed))) db.exec(stmt)
    expect(columnsOf(db, 'content_articles')).not.toContain('price')
    expect(columnsOf(db, 'content_articles_drafts')).not.toContain('price')
  })

  it('drops a searchable column once FTS is rebuilt on the remaining branches', () => {
    const db = bootDb()
    const updated: Seed = { ...seed, branches: seed.branches.filter(b => b.alias !== 'title') }
    for (const stmt of [...generateDropColumn(seed, 'title', readSqliteState(db, seed)), ...planFtsRebuild(updated, readSqliteState(db, seed))]) db.exec(stmt)
    expect(columnsOf(db, 'content_articles')).not.toContain('title')
    db.exec(`INSERT INTO content_articles (id, slug, status, price) VALUES ('a', 'a', 'draft', 1)`)
  })

  it('drops a non-indexed column unchanged', () => {
    const db = bootDb()
    for (const stmt of generateDropColumn(seed, 'notes', readSqliteState(db, seed))) db.exec(stmt)
    expect(columnsOf(db, 'content_articles')).not.toContain('notes')
  })
})

describe('generateRetypeColumn — executed against SQLite', () => {
  it('retypes an indexed column, keeps data, and restores its index', () => {
    const db = bootDb()
    db.exec(`INSERT INTO content_articles (id, slug, status, price) VALUES ('a', 'a', 'draft', 12.5)`)
    const target = { id: 'br_02', alias: 'price', label: 'Price', type: 'text' as const }
    for (const stmt of generateRetypeColumn(seed, target, readSqliteState(db, seed))) db.exec(stmt)
    const row = db.prepare(`SELECT price FROM content_articles WHERE id = 'a'`).get() as { price: string }
    expect(row.price).toBe('12.5')
    const indexes = db.prepare(`PRAGMA index_list(content_articles)`).all() as { name: string }[]
    expect(indexes.map(i => i.name)).toContain('idx_articles:price')
  })

  it('retypes a searchable column and rebuilds FTS afterwards', () => {
    const db = bootDb()
    db.exec(`INSERT INTO content_articles (id, slug, status, title) VALUES ('a', 'a', 'draft', 'hello')`)
    const target = { id: 'br_01', alias: 'title', label: 'Title', type: 'richtext' as const }
    const retyped: Seed = { ...seed, branches: seed.branches.map(b => (b.id === 'br_01' ? { ...b, type: 'richtext' as const } : b)) }
    for (const stmt of [...generateRetypeColumn(seed, target, readSqliteState(db, seed)), ...planFtsRebuild(retyped, readSqliteState(db, seed))]) db.exec(stmt)
    const hit = db.prepare(`SELECT entry_id FROM fts_articles WHERE fts_articles MATCH 'hello'`).get() as { entry_id: string }
    expect(hit.entry_id).toBe('a')
  })
})

describe('indexes of an encrypted branch — executed against SQLite', () => {
  const customers: Seed = {
    slug: 'customers',
    label: 'Customers',
    displayNameAlias: 'name',
    allowDrafts: true,
    branches: [
      { id: 'br_01', alias: 'name', label: 'Name', type: 'text' },
      { id: 'br_02', alias: 'tax_code', label: 'Tax code', type: 'text', policies: { classification: 'confidential' } },
    ],
  }
  const LEGACY_INDEX = 'CREATE INDEX IF NOT EXISTS idx_customers_tax_code ON content_customers(tax_code);'

  function bootCustomers(...extra: string[]): DatabaseSync {
    const db = new DatabaseSync(':memory:')
    for (const stmt of [...planCreateSeed(customers), ...extra]) db.exec(stmt)
    return db
  }

  function indexesOf(db: DatabaseSync): string[] {
    return (db.prepare('PRAGMA index_list(content_customers)').all() as { name: string }[]).map(i => i.name)
  }

  it('creates the blind index only, never one on the ciphertext', () => {
    const db = bootCustomers()

    const indexes = indexesOf(db)

    expect(indexes).toContain('idx_customers:tax_code_bidx')
    expect(indexes).not.toContain('idx_customers:tax_code')
    expect(indexes).toContain('idx_customers:name')
  })

  it('removes the index an earlier version left on the ciphertext when the seed is next saved', () => {
    const db = bootCustomers(LEGACY_INDEX)

    const { statements } = planExtendSeed(customers, readSqliteState(db, customers))
    for (const stmt of statements) db.exec(stmt)

    expect(indexesOf(db)).not.toContain('idx_customers_tax_code')
    expect(indexesOf(db)).toContain('idx_customers:tax_code_bidx')
  })

  it('drops an encrypted column that still carries the index of an earlier version', () => {
    const db = bootCustomers(LEGACY_INDEX)

    for (const stmt of generateDropColumn(customers, 'tax_code', readSqliteState(db, customers))) db.exec(stmt)

    expect(columnsOf(db, 'content_customers')).not.toContain('tax_code')
  })
})
