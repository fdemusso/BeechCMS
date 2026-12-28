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
  generateAddDraftColumns,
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
  generateDropIndexesOn,
  fieldColumns,
  generateFreeIndexNames,
  generateRenameColumn,
  hasBlindIndex,
  junctionTableName,
  draftTableName,
  ftsTableName,
  tableName,
} from './ddl.js'
import type { SeedPhysicalState } from './physical-state.js'
import { generateJunctionRevisionTriggerDrops, generateRevisionTable, generateRevisionTriggers } from './revision-ddl.js'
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

/**
 * The revision triggers of a junction table are named after the alias. Before a table gets them, the names are
 * freed: a table renamed away from the alias may still hold them, and `IF NOT EXISTS` would skip the new ones.
 */
function freeJunctionTriggerNames(seed: Seed, alias: string): string[] {
  return generateJunctionRevisionTriggerDrops(junctionTableName(seed.slug, alias))
}

/**
 * Everything a field rename needs: {@link generateRenameColumn} and, for a multi-relation, the triggers of the
 * renamed junction table under its new name. Destructive: run through `ISchemaMutator.execDestructive`.
 */
export function planRenameBranch(seed: Seed, from: string, to: string, state: SeedPhysicalState): string[] {
  const statements = generateRenameColumn(seed, from, to, state)
  const branch = seed.branches.find(b => b.alias === from)
  if (!branch || !isMultiRelation(branch)) return statements
  const renamed: Seed = { ...seed, branches: [{ ...branch, alias: to }] }
  return [
    ...statements,
    ...freeJunctionTriggerNames(seed, from),
    ...freeJunctionTriggerNames(seed, to),
    generateRevisionTable(),
    ...generateRevisionTriggers(renamed),
  ]
}

/**
 * An earlier version renamed an encrypted field and left its blind index under the old alias, so every later
 * write failed. The rows still hold the right hashes: the column is renamed to follow the field.
 *
 * Such a column still carries an index while the column it was made for is gone. A field was renamed only if
 * the stored definition already asked for a blind index: one that is becoming encrypted now has no hashes.
 */
function findLeftBehindBlindIndexes(seed: Seed, state: SeedPhysicalState, previous?: Seed | null): [string, string][] {
  const table = tableName(seed)
  const columns = [...(state.tables.get(table) ?? [])]
  const present = new Set(columns)
  const wasEncrypted = new Set(previous?.branches.filter(hasBlindIndex).map(b => b.alias))
  const defined = new Set(seed.branches.map(b => b.alias))

  const waiting = seed.branches
    .filter(b => !isMultiRelation(b) && hasBlindIndex(b) && wasEncrypted.has(b.alias))
    .map(b => b.alias)
    .filter(alias => present.has(alias) && !present.has(`${alias}_bidx`))
  const leftBehind = columns.filter(column =>
    column.endsWith('_bidx')
    && !defined.has(column)
    && !present.has(column.slice(0, -'_bidx'.length))
    && state.indexes.some(index => index.table === table && index.columns.includes(column)),
  )

  // The engine creates the blind index right after its field; a rename keeps both in place.
  const pairs = waiting.flatMap((alias): [string, string][] => {
    const next = columns[columns.indexOf(alias) + 1]
    return next && leftBehind.includes(next) ? [[next, `${alias}_bidx`]] : []
  })
  const unpairedColumns = leftBehind.filter(column => !pairs.some(([from]) => from === column))
  const unpairedAliases = waiting.filter(alias => !pairs.some(([, to]) => to === `${alias}_bidx`))
  if (unpairedColumns.length === 1 && unpairedAliases.length === 1) {
    pairs.push([unpairedColumns[0]!, `${unpairedAliases[0]}_bidx`])
  }
  return pairs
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
  const existingColumns = new Set(state.tables.get(tableName(seed)))
  const existingDraftColumns = state.tables.has(draftTableName(seed))
    ? new Set(state.tables.get(draftTableName(seed)))
    : undefined

  for (const [column, target] of findLeftBehindBlindIndexes(seed, state, previous)) {
    statements.push(
      ...generateDropIndexesOn(seed, [column], state),
      `ALTER TABLE ${tableName(seed)} RENAME COLUMN ${column} TO ${target};`,
    )
    existingColumns.add(target)
    if (existingDraftColumns?.has(column) && !existingDraftColumns.has(target)) {
      statements.push(`ALTER TABLE ${draftTableName(seed)} RENAME COLUMN ${column} TO ${target};`)
      existingDraftColumns.add(target)
    }
  }
  statements.push(...generateFreeIndexNames(seed, state))

  // A draft table mirrors the fields: created when drafts are turned on, extended like the content table.
  if (seed.allowDrafts) {
    if (!existingDraftColumns) {
      statements.push(generateDraftTable(seed)!)
    } else {
      statements.push(...generateAddDraftColumns(seed, existingDraftColumns))
      // System column, not a branch.
      if (!existingDraftColumns.has('live_snapshot_at')) statements.push(generateAddDraftSnapshotColumn(seed))
    }
  }

  for (const branch of seed.branches) {
    if (isMultiRelation(branch)) {
      const parentIndex = `idx_${junctionTableName(seed.slug, branch.alias)}_parent`
      const table = junctionTableName(seed.slug, branch.alias)
      // A junction table without its own index is new, or lost its names to a rename.
      if (!state.indexes.some(index => index.table === table && index.name === parentIndex)) {
        statements.push(...freeJunctionTriggerNames(seed, branch.alias))
      }
      // junction table is CREATE IF NOT EXISTS — safe to re-emit
      statements.push(generateJunctionTable(seed, branch), ...generateJunctionIndexes(seed, branch))
      const dj = generateJunctionDraftTable(seed, branch)
      if (dj) statements.push(dj)
      continue
    }
    const isNew = !existingColumns.has(branch.alias)
    if (isNew) statements.push(generateAddColumn(seed, branch))
    // Checked for every field: one that was plain until now needs the column as much as a new one.
    const [, blindIndex] = fieldColumns(seed, branch.alias)
    if (blindIndex && existingColumns.has(blindIndex)) {
      // Left behind by a dropped field of the same name: its hashes must not answer for the new one.
      if (isNew) statements.push(`UPDATE ${tableName(seed)} SET ${blindIndex} = NULL;`)
    } else if (blindIndex && hasBlindIndex(branch)) {
      statements.push(`ALTER TABLE ${tableName(seed)} ADD COLUMN ${blindIndex} TEXT;`)
    }
  }
  // System column, not a branch: the branch loop above can never emit it.
  if (!existingColumns.has('deleted_at')) {
    statements.push(...generateEnableSoftDelete(seed))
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
