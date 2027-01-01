// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from 'vitest'
import type { ISchemaMutator, ISeedRegistry, PhysicalForeignKey } from '@beechcms/core'
import { ensureLiveReferences, planReferenceTeardown } from './relation-storage'

const deadKey: PhysicalForeignKey = {
  table: 'content_posts', column: 'author', referencedTable: 'content_authors', referencedTableExists: false,
}

function makeMutator(keys: PhysicalForeignKey[]) {
  return {
    getForeignKeys: vi.fn().mockResolvedValue(keys),
    // `content_posts_drafts` is the table of another type, `posts_drafts`, which has the same field.
    getColumns: vi.fn(async (table: string) => (table === 'content_posts' || table === 'content_posts_drafts'
      ? new Set(['id', 'slug', 'author']) : null)),
    getIndexes: vi.fn().mockResolvedValue([{ name: 'idx_posts_author', columns: ['author'] }]),
    getTriggers: vi.fn().mockResolvedValue([]),
    execDestructive: vi.fn().mockResolvedValue(undefined),
  }
}

const registry = () => ({ all: () => [] }) as unknown as ISeedRegistry
const asMutator = (mutator: ReturnType<typeof makeMutator>) => mutator as unknown as ISchemaMutator

describe('planReferenceTeardown', () => {
  it('drops the index and the column that point at the type', async () => {
    const mutator = makeMutator([{ ...deadKey, referencedTableExists: true }])

    const statements = await planReferenceTeardown(asMutator(mutator), 'authors')

    expect(statements).toEqual(['DROP INDEX IF EXISTS "idx_posts_author";', 'ALTER TABLE content_posts DROP COLUMN author;'])
  })
})

describe('ensureLiveReferences', () => {
  it('repairs once for one registry', async () => {
    const mutator = makeMutator([deadKey])
    const seeds = registry()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await ensureLiveReferences(asMutator(mutator), seeds)
    await ensureLiveReferences(asMutator(mutator), seeds)

    expect(mutator.execDestructive).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('runs no DDL on a sound database', async () => {
    const mutator = makeMutator([{ ...deadKey, referencedTableExists: true }])

    await ensureLiveReferences(asMutator(mutator), registry())

    expect(mutator.execDestructive).not.toHaveBeenCalled()
  })

  it('resolves when the repair fails, so the request goes on', async () => {
    const mutator = makeMutator([deadKey])
    mutator.execDestructive.mockRejectedValue(new Error('D1 unavailable'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const result = await ensureLiveReferences(asMutator(mutator), registry())

    expect(result).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
