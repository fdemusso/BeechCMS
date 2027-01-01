// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../types.js'
import {
  draftTableName,
  ftsTableName,
  indexableSearchBranches,
  isDraftJunction,
  isDraftTable,
  isMultiRelation,
  junctionTableName,
  tableName,
} from './ddl.js'

/** One index of a seed table, with the columns it covers in index order. */
export interface PhysicalIndex {
  name: string
  table: string
  columns: readonly string[]
}

/**
 * What the database really holds for one seed. A definition says what should exist; a schema change that trusts it
 * breaks on a database that drifted from it. The caller reads the state, the DDL planners only look at it.
 */
export interface SeedPhysicalState {
  /**
   * Column names of every table of the seed that exists, keyed by table name (see {@link seedTables}),
   * in the order the database lists them. A table that only shares the name is in `foreignTables` instead.
   */
  tables: ReadonlyMap<string, ReadonlySet<string>>
  /** Indexes created on those tables; the ones SQLite makes for a primary key are left out. */
  indexes: readonly PhysicalIndex[]
  /** Tables that have the name of one of the seed's tables and belong to something else. Never to be touched. */
  foreignTables: ReadonlySet<string>
  /** Columns of the content table declared `NOT NULL`. Only the system ones are, unless an earlier version made the table. */
  notNullColumns: ReadonlySet<string>
  /** Triggers of the content table, each with its statement as SQLite stores it. */
  triggers: readonly { name: string; sql: string }[]
}

/** One table the engine may have created for a seed. */
export interface SeedTable {
  name: string
  kind: 'content' | 'drafts' | 'search' | 'junction' | 'junctionDrafts'
  /** Alias of the relation a junction table belongs to. */
  alias?: string
  /** Whether the definition asks for the table. One it does not ask for may be left from an earlier definition. */
  needed: boolean
  /**
   * Whether a table with these columns is the one meant here. Names are built by concatenation, so the drafts of
   * `p` and the entries of `p_drafts` share one; the system columns tell them apart.
   */
  isOwn(columns: ReadonlySet<string>): boolean
}

/** Every table the engine may have created for `seed`, whether or not it exists. */
export function seedTables(seed: Seed): SeedTable[] {
  const needsDrafts = seed.allowDrafts === true
  const junctions = seed.branches.filter(isMultiRelation).flatMap(({ alias }): SeedTable[] => {
    const name = junctionTableName(seed.slug, alias)
    return [
      { name, kind: 'junction', alias, needed: true, isOwn: columns => columns.has('parent_id') },
      { name: `${name}_drafts`, kind: 'junctionDrafts', alias, needed: needsDrafts, isOwn: isDraftJunction },
    ]
  })
  return [
    { name: tableName(seed), kind: 'content', needed: true, isOwn: columns => columns.has('id') && columns.has('slug') },
    { name: draftTableName(seed), kind: 'drafts', needed: needsDrafts, isOwn: isDraftTable },
    { name: ftsTableName(seed), kind: 'search', needed: indexableSearchBranches(seed).length > 0, isOwn: columns => columns.has('entry_id') },
    ...junctions,
  ]
}

/** Sorts the tables found in the database into the seed's own and the foreign ones. `columnsOf` holds the tables that exist. */
export function sortSeedTables(seed: Seed, columnsOf: ReadonlyMap<string, ReadonlySet<string>>): Pick<SeedPhysicalState, 'tables' | 'foreignTables'> {
  const tables = new Map<string, ReadonlySet<string>>()
  const foreignTables = new Set<string>()
  for (const { name, isOwn } of seedTables(seed)) {
    const columns = columnsOf.get(name)
    if (!columns) continue
    if (isOwn(columns)) tables.set(name, columns)
    else foreignTables.add(name)
  }
  return { tables, foreignTables }
}
