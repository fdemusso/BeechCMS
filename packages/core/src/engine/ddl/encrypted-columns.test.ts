// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import type { Branch, Seed } from '../types.js'
import { planCreateSeed, planDropBranch, planExtendSeed } from './seed-ddl.js'
import { readSqliteState } from './test-support/sqlite-state.js'

const seedOf = (policies: Branch['policies']): Seed => ({
  slug: 'parts',
  label: 'Parts',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'code', label: 'Code', type: 'text', policies },
  ],
})

const encrypted = seedOf({ classification: 'confidential', filter: true, unique: true })

function boot(seed: Seed): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  for (const statement of planCreateSeed(seed)) db.exec(statement)
  return db
}

it('a unique field that stops being encrypted refuses a duplicate in clear', () => {
  const db = boot(encrypted)
  const plain = seedOf({ unique: true })

  for (const statement of planExtendSeed(plain, readSqliteState(db, plain), encrypted).statements) db.exec(statement)
  db.exec(`INSERT INTO content_parts (id, slug, code) VALUES ('e1', 'e1', 'A-1')`)

  expect(() => db.exec(`INSERT INTO content_parts (id, slug, code) VALUES ('e2', 'e2', 'A-1')`)).toThrow('UNIQUE constraint failed: content_parts.code')
})

it('dropping an encrypted field removes its hashes too', () => {
  const db = boot(encrypted)

  for (const statement of planDropBranch(encrypted, 'code', readSqliteState(db, encrypted))) db.exec(statement)

  const columns = db.prepare(`SELECT name FROM pragma_table_info('content_parts') WHERE name LIKE 'code%'`).all()
  expect(columns).toEqual([])
})
