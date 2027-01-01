// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Cleanup of the foreign keys a definition no longer shows: junction tables and columns left by a removed relation,
 * or pointing at a deleted content type. Ownership and target are read from the database's foreign keys, never
 * from table names: `rel_p_b_drafts` may be the drafts table of `b` or the junction of a field named `b_drafts`.
 */

import type { Seed } from '../types.js'
import { isMultiRelation, junctionTableName, tableName } from './ddl.js'
import type { PhysicalIndex } from './physical-state.js'
import { generateRuleRemoval, type WriteRule } from './write-rules.js'

/** One foreign key of a content or junction table. */
export interface PhysicalForeignKey {
  table: string
  column: string
  referencedTable: string
  /** False when the content table the key points at has been dropped. */
  referencedTableExists: boolean
}

/** What the database holds around a set of foreign keys whose columns are about to be dropped. */
export interface ReferenceColumnState {
  /** Column names of the referencing content tables and of their drafts tables, keyed by table name. */
  tables: ReadonlyMap<string, ReadonlySet<string>>
  indexes: readonly PhysicalIndex[]
  /** Write rules of those tables. A required relation is named in them until its definition is saved without it. */
  rules: ReadonlyMap<string, readonly WriteRule[]>
}

const isJunction = (table: string): boolean => table.startsWith('rel_')

/** The drafts table's own key to its live row. It goes with the type, it is not a relation. */
const isDraftMirrorKey = (key: PhysicalForeignKey): boolean =>
  key.column === 'entry_id' && key.table === `${key.referencedTable}_drafts`

/**
 * Adds the drafts junction of every junction in `selected`: it declares no key to the target, so nothing else would
 * pick it up when its relation goes.
 */
function withDraftJunctions(selected: PhysicalForeignKey[], keys: readonly PhysicalForeignKey[]): PhysicalForeignKey[] {
  const drafts = new Set(selected.filter(key => isJunction(key.table)).map(key => `${key.table}_drafts`))
  const twins = keys.filter(key => key.column === 'entry_id' && drafts.has(key.table) && !selected.includes(key))
  return [...twins, ...selected]
}

/** Foreign keys that point at the content type `slug`, its own relations and junctions included. */
export function referencesToSeed(slug: string, keys: readonly PhysicalForeignKey[]): PhysicalForeignKey[] {
  // `content_{slug}_drafts` may be the table of the type `{slug}_drafts`: only a drafts junction keys on it as ours.
  const pointsAtSeed = (key: PhysicalForeignKey): boolean =>
    key.referencedTable === `content_${slug}`
    || (key.referencedTable === `content_${slug}_drafts` && isJunction(key.table) && key.column === 'entry_id')
  return withDraftJunctions(keys.filter(key =>
    pointsAtSeed(key)
    && (isJunction(key.table) || key.table.startsWith('content_'))
    && !isDraftMirrorKey(key)), keys)
}

/**
 * Foreign keys that point at a content table which no longer exists. Every write to their table fails with
 * `no such table`. Nothing of value is behind them: dropping the parent or target table already deleted the
 * junction rows (or set the columns to NULL) through the key's `ON DELETE` rule.
 *
 * Keys of a field that a definition in `seeds` still declares are left alone, so a table never loses a column
 * its definition names.
 */
export function deadReferences(keys: readonly PhysicalForeignKey[], seeds: readonly Seed[]): PhysicalForeignKey[] {
  const declared = new Set(seeds.flatMap(seed => seed.branches
    .filter(branch => branch.type === 'relation')
    .flatMap(branch => {
      if (!isMultiRelation(branch)) return [`${tableName(seed)}.${branch.alias}`]
      const junction = junctionTableName(seed.slug, branch.alias)
      return [`${junction}.parent_id`, `${junction}.target_id`, `${junction}_drafts.entry_id`]
    })))
  return withDraftJunctions(keys.filter(key =>
    !key.referencedTableExists
    && key.referencedTable.startsWith('content_')
    && !isDraftMirrorKey(key)
    && !declared.has(`${key.table}.${key.column}`)), keys)
}

/**
 * Junction tables of `slug` whose field is not in the definition, keyed by field alias.
 *
 * @param slug The seed that owns the junctions.
 * @param definedAliases Aliases of the seed's multi-relation fields.
 * @param keys Foreign keys of the database.
 */
export function orphanJunctions(
  slug: string,
  definedAliases: ReadonlySet<string>,
  keys: readonly PhysicalForeignKey[],
): Map<string, string[]> {
  const prefix = junctionTableName(slug, '')
  const orphans = new Map<string, string[]>()
  for (const key of keys) {
    const ofDrafts = key.column === 'entry_id' && key.referencedTable === `content_${slug}_drafts`
    const ofLive = key.column === 'parent_id' && key.referencedTable === `content_${slug}`
    if (!key.table.startsWith(prefix) || !(ofDrafts || ofLive)) continue
    const name = key.table.slice(prefix.length)
    const alias = ofDrafts ? name.replace(/_drafts$/, '') : name
    if (definedAliases.has(alias)) continue
    // The drafts junction first: it is the one that leans on the other half of the relation.
    const tables = orphans.get(alias) ?? []
    orphans.set(alias, ofDrafts ? [key.table, ...tables] : [...tables, key.table])
  }
  return orphans
}

/**
 * Statements that remove the given foreign keys: a junction table is dropped whole, a column of a content table is
 * dropped with its indexes and write rules, from the drafts table too.
 */
export function generateDropReferences(keys: readonly PhysicalForeignKey[], state: ReferenceColumnState): string[] {
  const junctions = new Set(keys.filter(key => isJunction(key.table)).map(key => key.table))
  const statements = [...junctions].map(table => `DROP TABLE IF EXISTS ${table};`)

  const columnKeys = keys.filter(key => !isJunction(key.table))
  for (const [table, rules] of state.rules) {
    const dropped = columnKeys.filter(key => table === key.table || table === `${key.table}_drafts`).map(key => key.column)
    statements.push(...generateRuleRemoval(table, rules, new Set(dropped)))
  }

  for (const { table, column } of columnKeys) {
    for (const holder of [table, `${table}_drafts`]) {
      if (!state.tables.get(holder)?.has(column)) continue
      statements.push(
        ...state.indexes
          .filter(index => index.table === holder && index.columns.includes(column))
          // An index name is not always a plain identifier (`uq_{slug}:{alias}`).
          .map(index => `DROP INDEX IF EXISTS "${index.name.replaceAll('"', '""')}";`),
        `ALTER TABLE ${holder} DROP COLUMN ${column};`,
      )
    }
  }
  return statements
}
