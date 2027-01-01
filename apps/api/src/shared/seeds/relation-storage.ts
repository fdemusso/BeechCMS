// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  deadReferences,
  generateDropReferences,
  isDraftTable,
  referencesToSeed,
  storedWriteRules,
  type ISchemaMutator,
  type ISeedRegistry,
  type PhysicalForeignKey,
  type ReferenceColumnState,
  type WriteRule,
} from '@beechcms/core'

/** Reads the tables, indexes and write rules behind the columns that `keys` name, for {@link generateDropReferences}. */
export async function readReferenceColumns(
  schemaMutator: ISchemaMutator,
  keys: readonly PhysicalForeignKey[],
): Promise<ReferenceColumnState> {
  const tables = new Map<string, Set<string>>()
  const indexes: ReferenceColumnState['indexes'][number][] = []
  const rules = new Map<string, WriteRule[]>()
  const contentTables = new Set(keys.map(key => key.table).filter(table => table.startsWith('content_')))
  for (const table of [...contentTables].flatMap(name => [name, `${name}_drafts`])) {
    const columns = await schemaMutator.getColumns(table)
    // `content_{slug}_drafts` may be the table of the type `{slug}_drafts`, whose columns are not ours to drop.
    if (!columns || (!contentTables.has(table) && !isDraftTable(columns))) continue
    tables.set(table, columns)
    for (const index of await schemaMutator.getIndexes(table)) indexes.push({ ...index, table })
    rules.set(table, storedWriteRules(table, await schemaMutator.getTriggers(table)))
  }
  return { tables, indexes, rules }
}

/**
 * Statements that must run before `content_{slug}` is dropped: every foreign key pointing at it goes, the type's
 * own self-relations first (a `RESTRICT` one stops the drop) and whatever removed relations left in other types.
 */
export async function planReferenceTeardown(schemaMutator: ISchemaMutator, slug: string): Promise<string[]> {
  const keys = referencesToSeed(slug, await schemaMutator.getForeignKeys())
  return generateDropReferences(keys, await readReferenceColumns(schemaMutator, keys))
}

let repairs = new WeakMap<ISeedRegistry, Promise<void>>()
let warned = false

async function repair(schemaMutator: ISchemaMutator, registry: ISeedRegistry): Promise<void> {
  const keys = deadReferences(await schemaMutator.getForeignKeys(), registry.all())
  if (keys.length === 0) return
  await schemaMutator.execDestructive(generateDropReferences(keys, await readReferenceColumns(schemaMutator, keys)))
  console.warn(`[BeechCMS] Removed relation storage that pointed at deleted content types: ${keys.map(key => `${key.table}.${key.column}`).join(', ')}.`)
}

/**
 * Removes the relation storage an earlier version left pointing at a deleted content type: every write to the
 * table that holds it failed. A deletion now takes those keys with it, so this finds nothing on a sound database.
 *
 * Runs at most once per registry build per isolate. It never throws: a failed repair is retried by the next build.
 */
export function ensureLiveReferences(schemaMutator: ISchemaMutator, registry: ISeedRegistry): Promise<void> {
  const existing = repairs.get(registry)
  if (existing) return existing
  const pending = repair(schemaMutator, registry).catch((error: unknown) => {
    if (warned) return
    warned = true
    console.warn('[BeechCMS] Could not remove the relation storage of deleted content types.', error)
  })
  repairs.set(registry, pending)
  return pending
}
