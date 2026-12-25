// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { IIdGenerator } from '../../common/id-generator.js'

/**
 * @module Engine/Validation/RepeaterRows
 *
 * Identity of `repeater` rows, so a row can be told apart from its position.
 */

/** Key that carries a repeater row's identity. No sub-field can use it: an alias starts with a lowercase letter. */
export const REPEATER_ROW_ID_KEY = '_id'

/** Accepted shape of a row id. Unique within its list, not across entries. */
export const REPEATER_ROW_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

type Row = Record<string, unknown>

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rowIdOf(row: Row): string | undefined {
  const id = row[REPEATER_ROW_ID_KEY]
  return typeof id === 'string' && id !== '' ? id : undefined
}

/** Copy of `row` carrying `id` as its first key. */
function withRowId(row: Row, id: string): Row {
  const { [REPEATER_ROW_ID_KEY]: _replaced, ...fields } = row
  return { [REPEATER_ROW_ID_KEY]: id, ...fields }
}

/**
 * `rows` with an `_id` on every object row. A row stored without one gets an id derived from its position,
 * so the same stored content always reads the same ids.
 *
 * @param rows - The stored rows; not mutated.
 * @returns The rows, with non-object elements passed through unchanged.
 */
export function withPositionalRowIds(rows: readonly unknown[]): unknown[] {
  const taken = new Set<string>()
  for (const row of rows) {
    const id = isRow(row) ? rowIdOf(row) : undefined
    if (id !== undefined) taken.add(id)
  }

  return rows.map((row, position) => {
    if (!isRow(row)) return row
    const storedId = rowIdOf(row)
    if (storedId !== undefined) return withRowId(row, storedId)

    let id = `row-${position}`
    for (let suffix = 1; taken.has(id); suffix++) id = `row-${position}-${suffix}`
    taken.add(id)
    return withRowId(row, id)
  })
}

/**
 * `rows` with a generated `_id` on every object row that has none.
 *
 * @param rows - The validated rows; not mutated.
 * @param idGenerator - Source of the new ids.
 * @returns The rows, with non-object elements passed through unchanged.
 */
export function mintRowIds(rows: readonly unknown[], idGenerator: IIdGenerator): unknown[] {
  return rows.map((row) => (isRow(row) ? withRowId(row, rowIdOf(row) ?? idGenerator.uuid()) : row))
}
