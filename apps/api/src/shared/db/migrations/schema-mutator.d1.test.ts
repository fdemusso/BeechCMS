// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import { D1SchemaMutator } from './schema-mutator.d1'

function makeMockDb() {
  const runMock = vi.fn().mockResolvedValue({ success: true })
  const firstMock = vi.fn().mockResolvedValue(null)
  const allMock = vi.fn().mockResolvedValue({ results: [] })
  const bindMock = vi.fn(() => ({ run: runMock, first: firstMock, all: allMock }))
  const stmt = { bind: bindMock, run: runMock, first: firstMock, all: allMock }
  const prepareMock = vi.fn(() => stmt)
  const batchMock = vi.fn().mockResolvedValue([])

  return {
    db: {
      prepare: prepareMock,
      batch: batchMock,
    } as unknown as D1Database,
    prepareMock,
    bindMock,
    runMock,
    firstMock,
    allMock,
    batchMock,
  }
}

describe('D1SchemaMutator', () => {
  describe('getColumns', () => {
    it('returns null if table has no columns (empty result)', async () => {
      const { db, allMock } = makeMockDb()
      allMock.mockResolvedValueOnce({ results: [] })
      const mutator = new D1SchemaMutator(db)
      const cols = await mutator.getColumns('users')
      expect(cols).toBeNull()
    })

    it('returns set of column names when columns are found', async () => {
      const { db, allMock, prepareMock } = makeMockDb()
      allMock.mockResolvedValueOnce({
        results: [{ name: 'id' }, { name: 'email' }],
      })
      const mutator = new D1SchemaMutator(db)
      const cols = await mutator.getColumns('users')
      expect(prepareMock).toHaveBeenCalledWith('PRAGMA table_info(users)')
      expect(cols).toEqual(new Set(['id', 'email']))
    })

    it('throws error if table name is unsafe', async () => {
      const { db } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await expect(mutator.getColumns('users; DROP TABLE users;')).rejects.toThrow(
        'Unsafe table name',
      )
    })
  })

  describe('getForeignKeys', () => {
    it('reads only the content and junction tables that declare a reference, and marks a missing target', async () => {
      const { db, allMock, prepareMock, batchMock } = makeMockDb()
      allMock.mockResolvedValueOnce({
        results: [
          { name: 'content_posts', sql: 'CREATE TABLE content_posts (author TEXT REFERENCES content_gone(id))' },
          { name: 'content_plain', sql: 'CREATE TABLE content_plain (id TEXT)' },
          { name: 'users', sql: 'CREATE TABLE users (role TEXT REFERENCES roles(id))' },
        ],
      })
      batchMock.mockResolvedValueOnce([{ results: [{ from: 'author', table: 'content_gone' }] }])

      const keys = await new D1SchemaMutator(db).getForeignKeys()

      expect(keys).toEqual([{ table: 'content_posts', column: 'author', referencedTable: 'content_gone', referencedTableExists: false }])
      expect(prepareMock).toHaveBeenLastCalledWith('PRAGMA foreign_key_list(content_posts)')
    })

    it('returns no keys, and runs no batch, when no table declares a reference', async () => {
      const { db, batchMock } = makeMockDb()

      const keys = await new D1SchemaMutator(db).getForeignKeys()

      expect(keys).toEqual([])
      expect(batchMock).not.toHaveBeenCalled()
    })
  })

  describe('execDdl', () => {
    it('returns early if statements are empty', async () => {
      const { db, batchMock } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await mutator.execDdl([])
      expect(batchMock).not.toHaveBeenCalled()
    })

    it('prepares and executes batch DDL statements', async () => {
      const { db, batchMock, prepareMock } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await mutator.execDdl(['CREATE TABLE test (id TEXT)', 'CREATE INDEX idx ON test (id)'])
      expect(prepareMock).toHaveBeenCalledTimes(2)
      expect(batchMock).toHaveBeenCalled()
    })
  })

  describe('dropTable', () => {
    it('executes DROP TABLE IF EXISTS for a safe identifier', async () => {
      const { db, prepareMock, runMock } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await mutator.dropTable('articles')
      expect(prepareMock).toHaveBeenCalledWith('DROP TABLE IF EXISTS articles')
      expect(runMock).toHaveBeenCalled()
    })

    it('throws error on unsafe table name', async () => {
      const { db } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await expect(mutator.dropTable('articles; --')).rejects.toThrow('Unsafe identifier')
    })
  })

  describe('dropColumn', () => {
    it('executes ALTER TABLE DROP COLUMN for safe identifiers', async () => {
      const { db, prepareMock, runMock } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await mutator.dropColumn('articles', 'title')
      expect(prepareMock).toHaveBeenCalledWith('ALTER TABLE articles DROP COLUMN title')
      expect(runMock).toHaveBeenCalled()
    })

    it('throws error on unsafe column name', async () => {
      const { db } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await expect(mutator.dropColumn('articles', 'title;')).rejects.toThrow('Unsafe identifier')
    })
  })

  describe('renameColumn', () => {
    it('executes ALTER TABLE RENAME COLUMN for safe identifiers', async () => {
      const { db, prepareMock, runMock } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await mutator.renameColumn('articles', 'old_name', 'new_name')
      expect(prepareMock).toHaveBeenCalledWith('ALTER TABLE articles RENAME COLUMN old_name TO new_name')
      expect(runMock).toHaveBeenCalled()
    })

    it('throws error on unsafe parameters', async () => {
      const { db } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await expect(mutator.renameColumn('articles', 'old', 'new --')).rejects.toThrow('Unsafe identifier')
    })
  })

  describe('execDestructive', () => {
    it('returns early if statements are empty', async () => {
      const { db, batchMock } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await mutator.execDestructive([])
      expect(batchMock).not.toHaveBeenCalled()
    })

    it('prepares and executes batch destructive statements', async () => {
      const { db, batchMock, prepareMock } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await mutator.execDestructive(['DROP TABLE test'])
      expect(prepareMock).toHaveBeenCalledWith('DROP TABLE test')
      expect(batchMock).toHaveBeenCalled()
    })
  })

  describe('fetchRows', () => {
    it('returns rows for the given table and columns', async () => {
      const { db, allMock, prepareMock } = makeMockDb()
      allMock.mockResolvedValueOnce({ results: [{ art_01: '/api/media/img.png' }] })
      const mutator = new D1SchemaMutator(db)
      const rows = await mutator.fetchRows('content_articles', ['art_01'])
      expect(prepareMock).toHaveBeenCalledWith('SELECT art_01 FROM content_articles')
      expect(rows).toEqual([{ art_01: '/api/media/img.png' }])
    })

    it('returns empty array when table has no rows', async () => {
      const { db, allMock } = makeMockDb()
      allMock.mockResolvedValueOnce({ results: [] })
      const mutator = new D1SchemaMutator(db)
      const rows = await mutator.fetchRows('content_articles', ['art_01'])
      expect(rows).toEqual([])
    })

    it('throws on unsafe table name', async () => {
      const { db } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await expect(mutator.fetchRows('content_articles; DROP TABLE users', ['col'])).rejects.toThrow('Unsafe identifier')
    })

    it('throws on unsafe column name', async () => {
      const { db } = makeMockDb()
      const mutator = new D1SchemaMutator(db)
      await expect(mutator.fetchRows('content_articles', ['col; --'])).rejects.toThrow('Unsafe identifier')
    })
  })
})
