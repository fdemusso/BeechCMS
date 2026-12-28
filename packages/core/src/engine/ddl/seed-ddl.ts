// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../types.js'
import {
  generateCreateTable,
  generateDraftTable,
  generateIndexes,
  generateFtsTable,
  generateFtsTriggers,
  generateVectorTable,
  generateAddColumn,
  generateAddDraftSnapshotColumn,
  generateJunctionTable,
  generateJunctionIndexes,
  generateJunctionDraftTable,
  generateEnableSoftDelete,
  generateDropUniqueIndex,
  generateDropCiphertextIndexes,
  isMultiRelation,
  isUniqueBranch,
  indexableSearchBranches,
  generateDropFts,
  draftTableName,
  ftsTableName,
  tableName,
} from './ddl.js'
import type { SeedPhysicalState } from './physical-state.js'
import { generateRevisionTable, generateRevisionTriggers } from './revision-ddl.js'
import { generateMediaReferenceTables, generateMediaReferenceTriggers } from './media-reference-ddl.js'

/**
 * Full create-from-scratch statement set for a seed. Mirrors the CLI's buildStatements.
 * Order: parent table → indexes → draft table → FTS table → FTS triggers →
 * per multi-relation: junction table → junction indexes → junction draft table.
 * Callers that create several seeds must order seeds with sortSeedsByDependencies
 * first so relation FK targets exist.
 */
export function planCreateSeed(seed: Seed): string[] {
  const stmts: string[] = [generateCreateTable(seed), ...generateIndexes(seed)]
  const draft = generateDraftTable(seed)
  if (draft) stmts.push(draft)
  const fts = generateFtsTable(seed)
  if (fts) stmts.push(fts, ...generateFtsTriggers(seed))
  const vector = generateVectorTable(seed)
  if (vector) stmts.push(vector)
  for (const branch of seed.branches) {
    if (!isMultiRelation(branch)) continue
    stmts.push(generateJunctionTable(seed, branch), ...generateJunctionIndexes(seed, branch))
    const dj = generateJunctionDraftTable(seed, branch)
    if (dj) stmts.push(dj)
  }
  stmts.push(...generateMediaReferenceTables(), ...generateMediaReferenceTriggers(seed))
  // Last: the triggers name the content table and every junction table.
  stmts.push(generateRevisionTable(), ...generateRevisionTriggers(seed))
  return stmts
}

export interface ExtendPlan {
  statements: string[]
  ftsRebuildNeeded: boolean
}

/** Whether the full-text index covers exactly the fields that are searchable now. */
function isFtsOutdated(seed: Seed, state: SeedPhysicalState): boolean {
  const indexed = new Set(state.tables.get(ftsTableName(seed)))
  indexed.delete('entry_id')
  const wanted = indexableSearchBranches(seed)
  return wanted.length !== indexed.size || wanted.some(branch => !indexed.has(branch.alias))
}

/**
 * Additive extension: given what the database holds for an existing content_{slug}
 * ({@link SeedPhysicalState}, read by the caller), return ONLY the statements
 * needed to add new branches — ADD COLUMN + indexes, plus junction tables for
 * new multi-relation branches. Never drops or renames a column.
 *
 * FTS: SQLite cannot ALTER an fts5 table's columns. When the indexed columns are not the searchable branches
 * any more (a field was added, made private, or had search turned off), ftsRebuildNeeded=true signals the
 * caller to run {@link planFtsRebuild} — no DROP is emitted here.
 *
 * Unique indexes: pass `previous` (the stored definition) to drop the index of a branch that stopped being
 * unique. Dropping an index removes a constraint, never data.
 */
export function planExtendSeed(seed: Seed, state: SeedPhysicalState, previous?: Seed | null): ExtendPlan {
  const statements: string[] = []
  const existingColumns = state.tables.get(tableName(seed)) ?? new Set<string>()
  const existingDraftColumns = state.tables.get(draftTableName(seed))

  for (const branch of seed.branches) {
    if (isMultiRelation(branch)) {
      // junction table is CREATE IF NOT EXISTS — safe to re-emit
      statements.push(generateJunctionTable(seed, branch), ...generateJunctionIndexes(seed, branch))
      const dj = generateJunctionDraftTable(seed, branch)
      if (dj) statements.push(dj)
      continue
    }
    if (existingColumns.has(branch.alias)) continue
    statements.push(generateAddColumn(seed, branch))
  }
  // System column, not a branch: the branch loop above can never emit it.
  if (!existingColumns.has('deleted_at')) {
    statements.push(...generateEnableSoftDelete(seed))
  }
  // Draft-table system column. ADD COLUMN is not idempotent, and there is nothing to alter without the table.
  if (seed.allowDrafts && existingDraftColumns && !existingDraftColumns.has('live_snapshot_at')) {
    statements.push(generateAddDraftSnapshotColumn(seed))
  }
  // Vector table is CREATE TABLE IF NOT EXISTS — safe and idempotent to emit if seed has indexable branches
  const vector = generateVectorTable(seed)
  if (vector) {
    statements.push(vector)
  }
  const stillUnique = new Set(seed.branches.filter(isUniqueBranch).map(b => b.alias))
  for (const branch of previous?.branches ?? []) {
    if (isUniqueBranch(branch) && !stillUnique.has(branch.alias)) {
      statements.push(generateDropUniqueIndex(seed, branch.alias))
    }
  }
  statements.push(...generateDropCiphertextIndexes(seed))
  // CREATE INDEX IF NOT EXISTS — idempotent, safe to re-run
  statements.push(...generateIndexes(seed))
  // CREATE TRIGGER IF NOT EXISTS — also installs them on a seed created before the media reference index or
  // the revision cache existed.
  statements.push(...generateMediaReferenceTables(), ...generateMediaReferenceTriggers(seed))
  statements.push(generateRevisionTable(), ...generateRevisionTriggers(seed))
  return { statements, ftsRebuildNeeded: isFtsOutdated(seed, state) }
}

/**
 * Destructive FTS rebuild (sprint 06). SQLite cannot ALTER an fts5 table's
 * columns, so when a searchable branch is added, renamed, retyped, or dropped
 * the only correct fix is to drop and recreate the `fts_{slug}` virtual table
 * (and its insert/update/delete triggers), then backfill from `content_{slug}`.
 *
 * A seed with no searchable branch gets only the drops, so no earlier index survives.
 * The returned statements are destructive and must run through ISchemaMutator.execDestructive, never execDdl.
 *
 * Order: drop triggers → drop fts table → recreate table → recreate triggers →
 * backfill existing rows.
 */
export function planFtsRebuild(seed: Seed): string[] {
  const branches = indexableSearchBranches(seed)
  const ftsTableDdl = generateFtsTable(seed)
  if (!ftsTableDdl) return generateDropFts(seed)

  const slug = seed.slug
  const ftsTable = `fts_${slug}`
  const contentTable = `content_${slug}`
  const cols = branches.map(b => b.alias)

  const triggers = generateFtsTriggers(seed)

  const ftsColList = ['entry_id', ...cols].join(', ')
  const selectList = ['id', ...cols].join(', ')

  return [
    ...generateDropFts(seed),
    ftsTableDdl,
    ...triggers,
    `INSERT INTO ${ftsTable}(${ftsColList}) SELECT ${selectList} FROM ${contentTable};`,
  ]
}
