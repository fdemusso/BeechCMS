// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/** Test support, left out of the build: reads the physical state of a seed from an in-memory SQLite database. */

import { DatabaseSync } from 'node:sqlite'
import type { Seed } from '../../types.js'
import { tableName } from '../ddl.js'
import { seedTables, sortSeedTables, type SeedPhysicalState } from '../physical-state.js'
import { planCreateSeed } from '../seed-ddl.js'

export function readSqliteState(db: DatabaseSync, seed: Seed): SeedPhysicalState {
  const columnsOf = new Map<string, Set<string>>()
  for (const { name } of seedTables(seed)) {
    const columns = db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]
    if (columns.length > 0) columnsOf.set(name, new Set(columns.map(column => column.name)))
  }
  const sorted = sortSeedTables(seed, columnsOf)
  const indexes: SeedPhysicalState['indexes'][number][] = []
  for (const table of sorted.tables.keys()) {
    const list = db.prepare(`PRAGMA index_list(${table})`).all() as { name: string; origin: string }[]
    for (const { name } of list.filter(index => index.origin === 'c')) {
      const info = db.prepare(`PRAGMA index_info("${name}")`).all() as { name: string }[]
      indexes.push({ name, table, columns: info.map(column => column.name) })
    }
  }
  const content = db.prepare(`PRAGMA table_info(${tableName(seed)})`).all() as { name: string; notnull: number }[]
  const triggers = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?`)
    .all(tableName(seed)) as { name: string; sql: string }[]
  return { ...sorted, indexes, triggers, notNullColumns: new Set(content.filter(column => column.notnull === 1).map(column => column.name)) }
}

/** The state of a database that holds exactly what {@link planCreateSeed} makes of `seed`. */
export function createdState(seed: Seed): SeedPhysicalState {
  const db = new DatabaseSync(':memory:')
  for (const statement of planCreateSeed(seed)) db.exec(statement)
  return readSqliteState(db, seed)
}
