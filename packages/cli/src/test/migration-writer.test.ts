// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { planCreateSeed, type Branch, type SchemaQueryExecutor, type Seed } from '@beechcms/core'
import { buildMigrationSql } from '../lib/migration-writer.js'
import { diffSeed } from '../lib/schema-diff.js'

const seedWith = (...branches: Branch[]): Seed => ({
  slug: 'people', label: 'Person', displayNameAlias: 'title',
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }, ...branches],
})

const email: Branch = { id: 'br_02', alias: 'email', label: 'Email', type: 'text' }
const protectedEmail: Branch = { ...email, policies: { classification: 'confidential', filter: true, unique: true } }

/** The migration that brings a table created from `before` in line with `after`, applied to that table. */
async function migrate(before: Seed, after: Seed): Promise<{ sql: string; db: DatabaseSync }> {
  const db = new DatabaseSync(':memory:')
  for (const statement of planCreateSeed(before)) db.exec(statement)
  const executor: SchemaQueryExecutor = {
    all: async <T>(query: string) => db.prepare(query).all() as T[],
  }
  const { sql } = buildMigrationSql([await diffSeed(after, executor)], { people: after })
  db.exec(sql)
  return { sql, db }
}

const names = (db: DatabaseSync, query: string): string[] => db.prepare(query).all().map(row => String(row.name))

describe('buildMigrationSql', () => {
  it('adds the blind index column of an encrypted field before its indexes', async () => {
    const { sql, db } = await migrate(seedWith(email), seedWith(protectedEmail))

    expect(names(db, 'PRAGMA table_info(content_people)')).toContain('email_bidx')
    expect(names(db, 'PRAGMA index_list(content_people)')).toEqual(
      expect.arrayContaining(['idx_people:email_bidx', 'uq_people:email']),
    )
    expect(sql).toContain('-- Rows already stored have no blind index: run POST /api/seeds/people/privacy-repair.')
  })

  it('adds both columns of a new encrypted field, with no repair to run', async () => {
    const { sql, db } = await migrate(seedWith(), seedWith(protectedEmail))

    expect(names(db, 'PRAGMA table_info(content_people)')).toEqual(expect.arrayContaining(['email', 'email_bidx']))
    expect(names(db, 'PRAGMA index_list(content_people)')).toContain('idx_people:email_bidx')
    expect(sql).not.toContain('privacy-repair')
  })

  it('gives the fields it adds the rules they have in a table created from scratch', async () => {
    const active: Branch = { id: 'br_03', alias: 'active', label: 'Active', type: 'boolean' }

    const { db } = await migrate(seedWith(), seedWith({ ...email, requiredOnCreate: true }, active))

    const insert = (values: string) => () => db.exec(`INSERT INTO content_people (id, slug, email, active) VALUES (${values})`)
    expect(insert(`'e1', 'e1', NULL, 1`)).toThrow('NOT NULL constraint failed: content_people.email')
    expect(insert(`'e1', 'e1', 'a@b.test', 9`)).toThrow('CHECK constraint failed: content_people.active')
    expect(insert(`'e1', 'e1', 'a@b.test', 1`)).not.toThrow()
  })
})
