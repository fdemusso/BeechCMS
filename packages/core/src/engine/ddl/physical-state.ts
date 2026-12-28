// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../types.js'
import { draftTableName, ftsTableName, isMultiRelation, junctionTableName, tableName } from './ddl.js'

/**
 * What the database really holds for one seed. A definition says what should exist; a schema change that trusts it
 * breaks on a database that drifted from it. The caller reads the state, the DDL planners only look at it.
 */
export interface SeedPhysicalState {
  /** Column names of every table of the seed that exists, keyed by table name (see {@link seedTableNames}). */
  tables: ReadonlyMap<string, ReadonlySet<string>>
}

/** Every table the engine may have created for `seed`, whether or not it exists. */
export function seedTableNames(seed: Seed): string[] {
  const junctions = seed.branches.filter(isMultiRelation).flatMap(branch => {
    const table = junctionTableName(seed.slug, branch.alias)
    return [table, `${table}_drafts`]
  })
  return [tableName(seed), draftTableName(seed), ftsTableName(seed), ...junctions]
}
