// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from 'vitest'
import { contentRevisionRepositoryFor, D1ContentRevisionRepository } from './content-revision.repository.d1'

type Statement = { sql: string; bound: unknown[] }

/** Records the SQL and binds; the unit tier may fake D1 (Rule 0.1), the revision triggers themselves are covered against real D1. */
function fakeD1(rows: Array<{ scope: string; revision: number }> = []) {
  const prepared: Statement[] = []
  const batches: Statement[][] = []
  const db = {
    prepare: (sql: string) => {
      const statement: Statement = { sql, bound: [] }
      prepared.push(statement)
      return {
        statement,
        bind(...values: unknown[]) {
          statement.bound = values
          return this
        },
        all: async () => ({ results: rows }),
      }
    },
    batch: vi.fn(async (statements: Array<{ statement: Statement }>) => {
      batches.push(statements.map((entry) => entry.statement))
      return []
    }),
  }
  return { db: db as unknown as D1Database, prepared, batches }
}

describe('D1ContentRevisionRepository', () => {
  it('reads every requested scope in one query and returns the revisions that exist', async () => {
    const { db, prepared } = fakeD1([{ scope: 'seed:posts', revision: 7 }])

    const revisions = await new D1ContentRevisionRepository(db).read(['seed:posts', 'seed:authors'])

    expect(prepared).toHaveLength(1)
    expect(prepared[0].sql).toContain('WHERE scope IN (SELECT value FROM json_each(?))')
    expect(prepared[0].bound).toEqual(['["seed:posts","seed:authors"]'])
    expect(revisions).toEqual(new Map([['seed:posts', 7]]))
  })

  it('does not query when there is no scope to read', async () => {
    const { db, prepared } = fakeD1()

    const revisions = await new D1ContentRevisionRepository(db).read([])

    expect(prepared).toHaveLength(0)
    expect(revisions.size).toBe(0)
  })

  it('installs the statements and the sentinel in one batch, sentinel last and never overwriting', async () => {
    const { db, batches } = fakeD1()

    await new D1ContentRevisionRepository(db).install(['CREATE TRIGGER a', 'CREATE TRIGGER b'], '@triggers:v1:fp')

    expect(batches).toHaveLength(1)
    expect(batches[0].map((statement) => statement.sql.slice(0, 14))).toEqual(['CREATE TRIGGER', 'CREATE TRIGGER', 'INSERT INTO co'])
    expect(batches[0][2].sql).toContain('ON CONFLICT(scope) DO NOTHING')
    expect(batches[0][2].bound).toEqual(['@triggers:v1:fp'])
  })
})

describe('contentRevisionRepositoryFor', () => {
  it('returns the same repository for the same binding, so the last known revision survives between requests', () => {
    const { db } = fakeD1()

    expect(contentRevisionRepositoryFor(db)).toBe(contentRevisionRepositoryFor(db))
  })

  it('builds a repository without throwing when the app has no DB binding', () => {
    expect(() => contentRevisionRepositoryFor(undefined as unknown as D1Database)).not.toThrow()
  })

  it('returns a different repository for another binding', () => {
    expect(contentRevisionRepositoryFor(fakeD1().db)).not.toBe(contentRevisionRepositoryFor(fakeD1().db))
  })
})
