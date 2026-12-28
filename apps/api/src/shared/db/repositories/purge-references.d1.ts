// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Which rows keep an entry from being erased, answered from the physical schema: the deployed
 * definition may name a rule the existing tables never got.
 */

import type { EntryReference } from '@beechcms/core'

interface ForeignKey {
  source: string
  column: string
  target: string
  targetColumn: string | null
  onDelete: string
  required: boolean
  /** `<seed>.<alias>`, as the caller knows the column. */
  field: string
}

/**
 * Foreign keys from the erased table outwards: every one but the last cascades, the last one refuses
 * the delete.
 */
export type BlockingPath = ForeignKey[]

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`

/** `SET NULL` on a `NOT NULL` column refuses the delete just as `RESTRICT` does. */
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

  const pragmas = await database.batch(
    tables.flatMap((table) => [
      database.prepare(`PRAGMA foreign_key_list(${quote(table)})`),
      database.prepare(`PRAGMA table_info(${quote(table)})`),
    ]),
  )

  const keysByTable = tables.map((source, index) => {
    const keys = pragmas[index * 2].results as ForeignKeyRow[]
    const columns = pragmas[index * 2 + 1].results as ColumnRow[]
    const required = new Set(columns.filter((column) => column.notnull === 1).map((column) => column.name))
    return keys.map((key) => ({
      source,
      field: fieldName(source, key, keys),
      column: key.from,
      target: key.table,
      targetColumn: key.to,
      onDelete: key.on_delete,
      required: required.has(key.from),
    }))
  })
  return keysByTable.flat()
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

  const counts = await database.batch<{ total: number }>(
    paths.map((path) => {
      const condition = referencingCondition(path, (column) => `${column} = ?1`)
      const source = quote(path[path.length - 1].source)
      return database
        .prepare(`SELECT COUNT(*) AS total FROM ${source} WHERE ${condition}${notItself(path, table, '?1')}`)
        .bind(id)
    }),
  )

  const totals = new Map<string, number>()
  paths.forEach((path, index) => {
    const total = counts[index].results?.[0]?.total ?? 0
    if (total === 0) return
    const { field } = path[path.length - 1]
    // Two cascade routes can end on the same column and count the same rows.
    totals.set(field, Math.max(totals.get(field) ?? 0, total))
  })
  return [...totals].map(([field, total]) => ({ field, total }))
}
