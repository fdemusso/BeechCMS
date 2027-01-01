// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { Seed } from '../types.js'
import { generateDropTable } from './ddl.js'
import {
  deadReferences,
  generateDropReferences,
  orphanJunctions,
  referencesToSeed,
  type PhysicalForeignKey,
  type ReferenceColumnState,
} from './relation-cleanup.js'
import { sortSeedTables } from './physical-state.js'
import { planCreateSeed } from './seed-ddl.js'
import { storedWriteRules, type WriteRule } from './write-rules.js'

const TITLE = { id: 'br_01', alias: 'title', label: 'Title', type: 'text' } as const

function seedOf(slug: string, ...relations: Seed['branches']): Seed {
  return { slug, label: slug, displayNameAlias: 'title', allowDrafts: true, branches: [TITLE, ...relations] }
}

function relation(id: string, alias: string, targetSeed: string, multiple = false): Seed['branches'][number] {
  return { id, alias, label: alias, type: 'relation', targetSeed, multiple, onDelete: 'RESTRICT' }
}

function database(...seeds: Seed[]): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const seed of seeds) for (const statement of planCreateSeed(seed)) db.exec(statement)
  return db
}

function tableNames(db: DatabaseSync): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(row => row.name)
}

function foreignKeys(db: DatabaseSync): PhysicalForeignKey[] {
  const names = new Set(tableNames(db))
  return [...names].flatMap(table =>
    (db.prepare(`PRAGMA foreign_key_list(${table})`).all() as { from: string; table: string }[]).map(key => ({
      table, column: key.from, referencedTable: key.table, referencedTableExists: names.has(key.table),
    })))
}

function columnsOf(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(column => column.name)
}

function columnState(db: DatabaseSync): ReferenceColumnState {
  const tables = new Map<string, Set<string>>()
  const indexes: ReferenceColumnState['indexes'][number][] = []
  const rules = new Map<string, WriteRule[]>()
  for (const table of tableNames(db)) {
    const triggers = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?`).all(table)
    rules.set(table, storedWriteRules(table, triggers as { name: string; sql: string }[]))
    tables.set(table, new Set(columnsOf(db, table)))
    for (const { name, origin } of db.prepare(`PRAGMA index_list(${table})`).all() as { name: string; origin: string }[]) {
      if (origin !== 'c') continue
      const columns = (db.prepare(`PRAGMA index_info("${name}")`).all() as { name: string }[]).map(column => column.name)
      indexes.push({ name, table, columns })
    }
  }
  return { tables, indexes, rules }
}

function ownTables(db: DatabaseSync, seed: Seed) {
  return sortSeedTables(seed, columnState(db).tables)
}

function drop(db: DatabaseSync, keys: PhysicalForeignKey[]): void {
  for (const statement of generateDropReferences(keys, columnState(db))) db.exec(statement)
}

describe('referencesToSeed', () => {
  it('lets a type with a linked, required RESTRICT relation to itself be dropped', () => {
    const node = seedOf('node', { ...relation('br_02', 'parent', 'node'), requiredOnCreate: true })
    const db = database(node)
    db.exec("INSERT INTO content_node (id, slug, status, title, parent, created_at, updated_at) VALUES ('a', 'a', 'published', 'A', 'a', 1, 1)")

    drop(db, referencesToSeed('node', foreignKeys(db)))
    for (const statement of generateDropTable(node, ownTables(db, node))) db.exec(statement)

    expect(tableNames(db)).not.toContain('content_node')
  })

  it('takes a required relation out of the write rules of another type and keeps the other rules', () => {
    const flag = { id: 'br_03', alias: 'flag', label: 'Flag', type: 'boolean', requiredOnCreate: true } as const
    const db = database(seedOf('target'), seedOf('owner', { ...relation('br_02', 'one', 'target'), requiredOnCreate: true }, flag))

    drop(db, referencesToSeed('target', foreignKeys(db)))

    const insert = (flagValue: string) => () => db.exec(`INSERT INTO content_owner (id, slug, flag) VALUES ('o', 'o', ${flagValue})`)
    expect(insert('NULL')).toThrow('NOT NULL constraint failed: content_owner.flag')
    expect(insert('9')).toThrow('CHECK constraint failed: content_owner.flag')
    expect(insert('1')).not.toThrow()
  })

  it('leaves the relations of the type whose table carries the drafts name', () => {
    const posts: Seed = { ...seedOf('p'), allowDrafts: false }
    const other = seedOf('p_drafts', relation('br_02', 'many', 'target', true), relation('br_03', 'parent', 'p_drafts'))
    const db = database(seedOf('target'), posts, other)

    const keys = referencesToSeed('p', foreignKeys(db))

    expect(keys).toEqual([])
  })
})

describe('deadReferences', () => {
  it('drops what points at a deleted type and leaves the other tables writable', () => {
    const target = seedOf('target')
    const owner = seedOf('owner', relation('br_02', 'one', 'target'), relation('br_03', 'many', 'target', true))
    const db = database(target, owner)
    for (const statement of generateDropTable(target, ownTables(db, target))) db.exec(statement)

    drop(db, deadReferences(foreignKeys(db), [seedOf('owner')]))

    expect(columnsOf(db, 'content_owner')).not.toContain('one')
    expect(columnsOf(db, 'content_owner_drafts')).not.toContain('one')
    expect(tableNames(db).filter(name => name.startsWith('rel_'))).toEqual([])
    db.exec("INSERT INTO content_owner (id, slug, status, title, created_at, updated_at) VALUES ('o', 'o', 'published', 'O', 1, 1)")
  })

  it('keeps the storage of a field its definition still declares', () => {
    const owner = seedOf('owner', relation('br_02', 'one', 'target'), relation('br_03', 'many', 'target', true))
    const db = database(seedOf('target'), owner)
    for (const statement of generateDropTable(seedOf('target'), ownTables(db, seedOf('target')))) db.exec(statement)

    const keys = deadReferences(foreignKeys(db), [owner])

    expect(keys).toEqual([])
  })
})

describe('orphanJunctions', () => {
  it('lists the junctions no field declares under their alias, drafts table first', () => {
    const owner = seedOf('owner', relation('br_02', 'many', 'target', true), relation('br_03', 'many_drafts', 'target', true))
    const db = database(seedOf('target'), { ...owner, allowDrafts: false })
    db.exec('DROP TABLE rel_owner_many_drafts')
    for (const statement of planCreateSeed(seedOf('owner', relation('br_02', 'many', 'target', true)))) db.exec(statement)

    const orphans = orphanJunctions('owner', new Set(['many_drafts']), foreignKeys(db))

    expect([...orphans]).toEqual([['many', ['rel_owner_many_drafts', 'rel_owner_many']]])
  })
})
