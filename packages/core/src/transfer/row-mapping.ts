// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../engine/types.js'
import { exportFieldName, type ExportProjectionOptions } from './confidential.js'
import { nonFlatBranches } from './flat-seed.js'
import type { ImportPayload, LineParseResult, TransferRecord } from './transfer.types.js'

/**
 * System columns exported for every seed, in this order, ahead of the branch columns.
 * `deleted_at` is deliberately absent: a trashed row is not exportable content, and the
 * repository's default `trashed: 'active'` mode never hands one to the producer anyway.
 */
export const EXPORT_SYSTEM_COLUMNS = ['id', 'slug', 'status', 'created_at', 'updated_at'] as const

/**
 * Columns the importer must never accept from a file: the engine owns them.
 * `id` is minted by `idGenerator.uuid()`, the timestamps by SQLite defaults. Accepting an
 * `id` from a file would also turn insert-only import (brief §2) into a covert upsert.
 */
const IMPORT_REJECTED_COLUMNS: ReadonlySet<string> = new Set([
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
])

/**
 * The ordered column projection for exporting `seed`: system columns, then one column per
 * scalar branch in declaration order, named as {@link exportFieldName} names it. Non-flat
 * branches are omitted — this projection is only ever used for CSV, and
 * `checkFormatCompatibility` has already refused a seed that has any. NDJSON export does
 * not call this.
 */
export function exportColumns(seed: Seed, options: ExportProjectionOptions = {}): string[] {
  const excluded = new Set(nonFlatBranches(seed).map((branch) => branch.alias))
  return [
    ...EXPORT_SYSTEM_COLUMNS,
    ...seed.branches
      .filter((branch) => !excluded.has(branch.alias))
      .map((branch) => exportFieldName(branch, options))
      .filter((name): name is string => name !== null),
  ]
}

/**
 * Projects an API-shaped record onto `columns` as CSV cells.
 * `null`/`undefined` become an empty field; booleans become `true`/`false`; everything else
 * is stringified. The record is expected to have already passed through `dbToApi`, so a
 * `date` branch arrives as a number and is written as its unix-seconds integer.
 */
export function toCsvCells(record: TransferRecord, columns: string[]): Array<string | null> {
  return columns.map((column) => {
    const value = record[column]
    if (value === null || value === undefined) return null
    if (typeof value === 'boolean') return value ? 'true' : 'false'
    if (typeof value === 'object') {
      throw new TypeError(`Cannot serialize non-scalar value for column "${column}" to CSV cell`)
    }
    return String(value)
  })
}

/**
 * Rebuilds a record from a CSV row. An empty cell is treated as ABSENT, not as null:
 * CSV cannot distinguish the two, and omitting the key lets the engine's own
 * required-field validation produce the error instead of this module guessing.
 */
export function fromCsvCells(columns: string[], cells: string[]): LineParseResult {
  if (cells.length !== columns.length) {
    return {
      ok: false,
      code: 'column_count_mismatch',
      message: `Expected ${columns.length} columns, received ${cells.length}`,
    }
  }

  const record: TransferRecord = Object.create(null)
  for (const [index, column] of columns.entries()) {
    if (column === '__proto__' || column === 'constructor' || column === 'prototype') continue
    const cell = cells[index] ?? ''
    if (cell === '') continue
    record[column] = cell
  }
  return { ok: true, record }
}

/**
 * Gives the cells of a CSV record the type of their branch. A CSV cell is always text, and the
 * validator takes a number or a boolean only as such. A cell that is neither stays as written, for
 * the validator to refuse.
 */
export function typeCsvRecord(seed: Seed, record: TransferRecord): TransferRecord {
  const types = new Map(seed.branches.map((branch) => [branch.alias, branch.type]))
  const result: TransferRecord = Object.create(null)
  for (const [key, value] of Object.entries(record)) {
    const type = types.get(key)
    if (type === 'number' && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
      result[key] = Number(value)
    } else if (type === 'boolean' && (value === 'true' || value === 'false')) {
      result[key] = value === 'true'
    } else {
      result[key] = value
    }
  }
  return result
}

/**
 * Splits a decoded record into the shape `ContentRepository.create` consumes, dropping the
 * engine-owned columns. Returns `data` WITHOUT `slug`/`status`, mirroring
 * `apps/api/src/features/content/handlers/create.ts:68-70`, so the import consumer can feed
 * `data` straight to `validateAndSanitizeSeedPayload` without re-filtering.
 */
export function toImportPayload(record: TransferRecord): ImportPayload {
  const data: TransferRecord = Object.create(null)
  for (const [key, value] of Object.entries(record)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    if (IMPORT_REJECTED_COLUMNS.has(key)) continue
    if (key === 'slug' || key === 'status') continue
    // An export writes null for an empty field: it is absent, as an empty CSV cell is.
    if (value === null) continue
    data[key] = value
  }

  const slug = typeof record['slug'] === 'string' && record['slug'] !== '' ? record['slug'] : undefined
  const status = typeof record['status'] === 'string' && record['status'] !== '' ? record['status'] : undefined

  return { ...(slug ? { slug } : {}), ...(status ? { status } : {}), data }
}
