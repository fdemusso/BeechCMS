// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Which rows keep an entry from being erased. Answered from the physical schema, because the deployed
 * definition may name a rule the existing tables never got; only whether a relation is required also
 * comes from the definition, because a table not saved since an earlier version may lack the rule.
 */

import { storedWriteRules, type EntryReference } from '@beechcms/core'

interface ForeignKey {
  source: string
  column: string
  target: string
  targetColumn: string | null
  onDelete: string
  /** `NOT NULL`, held by a write rule, or declared required by the seed that owns it. */
  required: boolean
  /** `<seed>.<alias>`, as the caller knows the column. */
  field: string
  /** Condition on the rows of `source` that belong to an entry in the Trash. */
  trashedCondition: string
}

/**
 * Foreign keys from the erased table outwards: every one but the last cascades, the last one refuses
 * the delete.
 */
export type BlockingPath = ForeignKey[]

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`

/** `SET NULL` cannot empty a required relation, so it refuses the delete just as `RESTRICT` does. */
function refusesDelete({ onDelete, required }: ForeignKey): boolean {
  return onDelete === 'RESTRICT' || onDelete === 'NO ACTION' || (onDelete === 'SET NULL' && required)
}

function pathsFrom(keys: ForeignKey[], table: string, followed: ForeignKey[]): BlockingPath[] {
  return keys
    // Each key once per path, so a self-referencing or circular cascade ends.
    .filter((key) => key.target === table && !followed.includes(key))
    .flatMap((key) => {
      if (refusesDelete(key)) return [[...followed, key]]
      return key.onDelete === 'CASCADE' ? pathsFrom(keys, key.source, [...followed, key]) : []
    })
}

interface ForeignKeyRow {
  from: string
  table: string
  to: string | null
  on_delete: string
}

interface ColumnRow {
  name: string
  notnull: number
}

/** Triggers keep a required column from being NULL; tables of earlier versions also declare it `NOT NULL`. */
async function readRequiredByRule(database: D1Database, tables: string[]): Promise<Map<string, string[]>> {
  const { results } = await database
    .prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'rule!_%' ESCAPE '!'`)
    .all<{ name: string; sql: string }>()
  const requiredIn = (table: string) =>
    storedWriteRules(table, results ?? []).filter((rule) => rule.constraint === 'NOT NULL').map((rule) => rule.column)
  return new Map(tables.map((table) => [table, requiredIn(table)]))
}

/**
 * The documented `PRAGMA` statements in one batch: D1 does not document their table-valued form.
 * Only tables that declare a reference are read.
 */
async function readForeignKeys(database: D1Database): Promise<ForeignKey[]> {
  const { results } = await database
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE '%REFERENCES%'`)
    .all<{ name: string }>()
  const tables = (results ?? []).map((row) => row.name)
  if (tables.length === 0) return []

  const requiredByRule = await readRequiredByRule(database, tables)
  const pragmas = await database.batch(
    tables.flatMap((table) => [
      database.prepare(`PRAGMA foreign_key_list(${quote(table)})`),
      database.prepare(`PRAGMA table_info(${quote(table)})`),
    ]),
  )

  const requiredFields = await readRequiredRelations(database)
  const keysByTable = tables.map((source, index) => {
    const keys = pragmas[index * 2].results as ForeignKeyRow[]
    const columns = pragmas[index * 2 + 1].results as ColumnRow[]
    const required = new Set([
      ...columns.filter((column) => column.notnull === 1).map((column) => column.name),
      ...requiredByRule.get(source)!,
    ])
    return keys.map((key) => {
      const field = fieldName(source, key, keys)
      return {
        source,
        field,
        column: key.from,
        target: key.table,
        targetColumn: key.to,
        onDelete: key.on_delete,
        required: required.has(key.from) || requiredFields.has(field),
        trashedCondition: trashedCondition(source, keys),
      }
    })
  })
  return keysByTable.flat()
}

/** `<seed>.<alias>` of every single relation the active definitions declare required. */
async function readRequiredRelations(database: D1Database): Promise<Set<string>> {
  const { results } = await database
    .prepare(
      `SELECT seeds.slug || '.' || json_extract(branch.value, '$.alias') AS field
         FROM seeds, json_each(seeds.definition, '$.branches') AS branch
        WHERE seeds.status = 'active'
          AND json_extract(branch.value, '$.type') = 'relation'
          AND json_extract(branch.value, '$.requiredOnCreate') = 1
          AND COALESCE(json_extract(branch.value, '$.multiple'), 0) = 0`,
    )
    .all<{ field: string }>()
  return new Set((results ?? []).map((row) => row.field))
}

/** A junction row is in the Trash when the entry that owns it is. */
function trashedCondition(source: string, tableKeys: ForeignKeyRow[]): string {
  if (source.startsWith('content_')) return '"deleted_at" IS NOT NULL'
  const parent = tableKeys.find((other) => other.from === 'parent_id')
  return parent ? `"parent_id" IN (SELECT "id" FROM ${quote(parent.table)} WHERE "deleted_at" IS NOT NULL)` : '0'
}

/** A content column names its field; a junction takes the seed from its `parent_id` reference. */
function fieldName(source: string, key: ForeignKeyRow, tableKeys: ForeignKeyRow[]): string {
  if (source.startsWith('content_')) return `${source.slice('content_'.length)}.${key.from}`
  const parent = tableKeys.find((other) => other.from === 'parent_id')
  if (!parent) return `${source}.${key.from}`
  const seed = parent.table.slice('content_'.length)
  return `${seed}.${source.slice(`rel_${seed}_`.length)}`
}

/** Every way a delete from `table` can be refused; empty when nothing can refuse it. */
export async function findBlockingPaths(database: D1Database, table: string): Promise<BlockingPath[]> {
  return pathsFrom(await readForeignKeys(database), table, [])
}

/** Condition on the rows of the path's last table that reference the rows selected by `rootCondition`. */
function referencingCondition(path: BlockingPath, rootCondition: (column: string) => string): string {
  let condition = rootCondition(quote(path[0].column))
  for (let step = 1; step < path.length; step++) {
    const referenced = quote(path[step].targetColumn ?? 'id')
    condition = `${quote(path[step].column)} IN (SELECT ${referenced} FROM ${quote(path[step - 1].source)} WHERE ${condition})`
  }
  return condition
}

/** A row that references itself does not hold itself back. */
function notItself(path: BlockingPath, table: string, id: string): string {
  return path[path.length - 1].source === table ? ` AND "id" <> ${id}` : ''
}

/** Subquery returning the ids of `table` that the path holds back. */
export function heldIdsSql(path: BlockingPath, table: string): string {
  let sql = ''
  for (let step = path.length - 1; step >= 0; step--) {
    const { source, column } = path[step]
    const match = sql ? `${quote(path[step + 1].targetColumn ?? 'id')} IN (${sql}) AND ` : ''
    const self = step === path.length - 1 && path.length === 1 ? notItself(path, table, quote(column)) : ''
    sql = `SELECT ${quote(column)} FROM ${quote(source)} WHERE ${match}${quote(column)} IS NOT NULL${self}`
  }
  return sql
}

/** Counts the rows, trashed ones included, that would make the database refuse to erase `id`. */
export async function findReferences(
  database: D1Database,
  paths: BlockingPath[],
  table: string,
  id: string,
): Promise<EntryReference[]> {
  if (paths.length === 0) return []

  const counts = await database.batch<{ total: number; trashed: number | null }>(
    paths.map((path) => {
      const condition = referencingCondition(path, (column) => `${column} = ?1`)
      const { source, trashedCondition: trashed } = path[path.length - 1]
      return database
        .prepare(`SELECT COUNT(*) AS total, SUM(${trashed}) AS trashed FROM ${quote(source)} WHERE ${condition}${notItself(path, table, '?1')}`)
        .bind(id)
    }),
  )

  const references = new Map<string, EntryReference>()
  paths.forEach((path, index) => {
    const { total = 0, trashed } = counts[index].results?.[0] ?? {}
    if (total === 0) return
    const { field } = path[path.length - 1]
    // Two cascade routes can end on the same column and count the same rows.
    if (total > (references.get(field)?.total ?? 0)) references.set(field, { field, total, trashed: trashed ?? 0 })
  })
  return [...references.values()]
}
