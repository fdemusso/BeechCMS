// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from 'vitest'
import { EntryReferencedError, type IDeletionLedger, type Seed } from '@beechcms/core'
import { D1ContentRepository } from './content.repository.d1'

const SEED = {
  slug: 'customer',
  displayNameAlias: 'title',
  allowDrafts: false,
  branches: [{ id: 'br_01', alias: 'title', type: 'text' }],
} as unknown as Seed

/**
 * A database where `content_ticket.customer` is a required `SET NULL` reference to the seed and two
 * tickets point at every customer.
 */
function referencedDatabase() {
  const prepare = vi.fn((sql: string) => {
    const statement = {
      bind: () => statement,
      first: async () => ({ id: 'e1', slug: 'acme', title: 'Acme' }),
      all: async () => ({ results: sql.includes('sqlite_master') ? [{ name: 'content_ticket' }] : [] }),
      run: vi.fn(),
    }
    return statement
  })
  const batch = vi
    .fn()
    .mockImplementation(async (statements: unknown[]) =>
      statements.length === 2
        ? [
            { results: [{ from: 'customer', table: 'content_customer', to: 'id', on_delete: 'SET NULL' }] },
            { results: [{ name: 'customer', notnull: 1 }] },
          ]
        : [{ results: [{ total: 2 }] }],
    )
  return { db: { prepare, batch } as unknown as D1Database, prepare }
}

describe('D1ContentRepository purge of a referenced entry', () => {
  it('rejects with the referencing field before the ledger and the DELETE', async () => {
    const { db, prepare } = referencedDatabase()
    const ledger = { append: vi.fn(), list: vi.fn() } as unknown as IDeletionLedger
    const repository = new D1ContentRepository(db, undefined, undefined, undefined, ledger)

    const purge = repository.purge(SEED, 'e1')

    await expect(purge).rejects.toBeInstanceOf(EntryReferencedError)
    await expect(purge).rejects.toMatchObject({ references: [{ field: 'ticket.customer', total: 2 }] })
    expect(ledger.append).not.toHaveBeenCalled()
    expect(prepare.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false)
  })

  it('bulkPurge reports the references per id and reads the schema once', async () => {
    const { db, prepare } = referencedDatabase()

    const result = await new D1ContentRepository(db).bulkPurge(SEED, ['e1', 'e2'])

    expect(result.failed).toMatchObject([
      { id: 'e1', references: [{ field: 'ticket.customer', total: 2 }] },
      { id: 'e2', references: [{ field: 'ticket.customer', total: 2 }] },
    ])
    expect(prepare.mock.calls.filter(([sql]) => sql.includes('foreign_key_list'))).toHaveLength(1)
  })

  it('findExpiredByRetention excludes the referenced ids in the query itself', async () => {
    const { db, prepare } = referencedDatabase()

    await new D1ContentRepository(db).findExpiredByRetention(SEED, 14, 2_000_000, 10)

    expect(prepare.mock.lastCall?.[0]).toContain('id NOT IN (SELECT "customer" FROM "content_ticket"')
  })
})
