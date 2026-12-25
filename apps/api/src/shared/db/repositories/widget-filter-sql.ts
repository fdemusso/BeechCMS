// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  buildColumnCondition,
  columnSql,
  tableName,
  widgetFilterKind,
  type FilterCondition,
  type FilterType,
  type ResolvedWidgetFilter,
  type Seed,
  type SelectLocale,
  type WidgetFilterKind,
  type WidgetFilterScope,
} from '@beechcms/core'

type Bindings = (string | number | boolean | null)[]
type RangeOperator = Extract<ResolvedWidgetFilter, { range: unknown }>['op']

const FILTER_TYPES: Record<WidgetFilterKind, FilterType> = {
  text: 'text',
  number: 'number',
  day: 'date',
  instant: 'date',
  boolean: 'boolean',
  tags: 'tags',
}

const COMPARISONS: Record<RangeOperator, string> = { eq: '=', gt: '>', gte: '>=', lt: '<', lte: '<=' }

/** A date is compared as a whole day, so each operator picks the end of the range it needs. */
function rangeConditions(op: RangeOperator, { start, end }: { start: number; end: number }): FilterCondition[] {
  switch (op) {
    case 'eq':
      return [{ op: 'gte', value: start }, { op: 'lt', value: end }]
    case 'lt':
      return [{ op: 'lt', value: start }]
    case 'lte':
      return [{ op: 'lt', value: end }]
    case 'gt':
      return [{ op: 'gte', value: end }]
    case 'gte':
      return [{ op: 'gte', value: start }]
  }
}

function filterSql(seed: Seed, filter: ResolvedWidgetFilter, bindings: Bindings, locale?: SelectLocale): string {
  const kind = widgetFilterKind(seed, filter.column)
  if (!kind) throw new Error('UNSAFE_COLUMN')
  const table = tableName(seed)

  if ('otherColumn' in filter) {
    if (widgetFilterKind(seed, filter.otherColumn) !== kind) throw new Error('UNSAFE_COLUMN')
    const column = columnSql(seed, table, filter.column, locale)
    const other = columnSql(seed, table, filter.otherColumn, locale)
    const comparison = `${column} ${COMPARISONS[filter.op]} ${other}`
    // NULL already never matches; two empty texts are as little of a match.
    return kind === 'text' ? `(${comparison} AND ${column} != '')` : comparison
  }

  const conditions: FilterCondition[] =
    'range' in filter
      ? rangeConditions(filter.op, filter.range)
      : [{ op: filter.op, value: 'value' in filter ? filter.value : null }]
  return buildColumnCondition(
    seed,
    table,
    { column: filter.column, type: FILTER_TYPES[kind], conditions },
    bindings,
    locale,
  )
}

/** The `AND …` clauses of the filters of a widget read, with their bindings in the same order. */
export function widgetFilterClause(seed: Seed, scope?: WidgetFilterScope): { sql: string; bindings: Bindings } {
  const bindings: Bindings = []
  const sql = (scope?.filters ?? [])
    .map((filter) => ` AND ${filterSql(seed, filter, bindings, scope?.locale)}`)
    .join('')
  return { sql, bindings }
}
