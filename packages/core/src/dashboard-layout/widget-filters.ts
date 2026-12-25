// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Filters of the number and table widgets: the one shape and the one set of rules read by the save
 * validation, the home, the builder and the widget routes. Nothing is ignored: a filter that cannot be
 * applied as written is an issue.
 */

import { z } from 'zod'
import { suggestName } from '../engine/seeds/closest-names.js'
import { resolvePolicies } from '../engine/privacy/policies.js'
import type { ActorContext, Seed } from '../engine/types.js'
import { isWidgetColumnExposed, isWidgetColumnStoredPlain, WIDGET_SYSTEM_COLUMNS } from './widget-columns.js'

export const MAX_WIDGET_FILTERS = 10
export const MAX_RELATIVE_DAYS = 9999
export const WIDGET_FILTER_OPERATORS = ['eq', 'gt', 'gte', 'lt', 'lte', 'contains', 'is_empty', 'is_not_empty'] as const
export type WidgetFilterOperator = (typeof WIDGET_FILTER_OPERATORS)[number]
export type WidgetFilterOperand =
  | { kind: 'value'; value: string | number | boolean }
  | { kind: 'date'; expression: string }
  | { kind: 'field'; column: string }
export interface WidgetFilter {
  column: string
  op: WidgetFilterOperator
  compare?: WidgetFilterOperand
}
export type WidgetFilterKind = 'text' | 'number' | 'day' | 'instant' | 'boolean' | 'tags'

export const widgetFilterSchema: z.ZodType<WidgetFilter> = z.strictObject({
  column: z.string().min(1).describe('Field alias or system column the filter reads.'),
  op: z
    .enum(WIDGET_FILTER_OPERATORS)
    .describe(
      'Text, id, status and single relation: `eq`, `contains`. Number and date: `eq`, `gt`, `gte`, `lt`, `lte`. Boolean: `eq`. Tags: `contains`. All: `is_empty`, `is_not_empty`.',
    ),
  compare: z
    .discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('value'),
        value: z
          .union([z.string(), z.number(), z.boolean()])
          .describe('Fixed value: a number, a boolean, a text, or a date as `YYYY-MM-DD`.'),
      }),
      z.strictObject({
        kind: z.literal('date'),
        expression: z.string().describe('Day relative to today: `{{today}}`, `{{today+7}}` or `{{today-30}}`.'),
      }),
      z.strictObject({
        kind: z.literal('field'),
        column: z.string().min(1).describe('Another field of the same entry, of the same kind.'),
      }),
    ])
    .optional()
    .describe('What the field is compared with; left out for `is_empty` and `is_not_empty`.'),
})

const EMPTINESS_OPERATORS: readonly WidgetFilterOperator[] = ['is_empty', 'is_not_empty']
const ORDERED_OPERATORS: readonly WidgetFilterOperator[] = ['eq', 'gt', 'gte', 'lt', 'lte']
const KIND_OPERATORS: Record<WidgetFilterKind, readonly WidgetFilterOperator[]> = {
  text: ['eq', 'contains'],
  number: ORDERED_OPERATORS,
  day: ORDERED_OPERATORS,
  instant: ORDERED_OPERATORS,
  boolean: ['eq'],
  tags: ['contains'],
}

function filterKind(seed: Seed, alias: string, actor?: ActorContext): WidgetFilterKind | null {
  if (!isWidgetColumnExposed(seed, alias, actor)) return null
  if (WIDGET_SYSTEM_COLUMNS.includes(alias)) {
    return alias === 'created_at' || alias === 'updated_at' ? 'instant' : 'text'
  }

  const branch = seed.branches.find((candidate) => candidate.alias === alias)!
  if (!isWidgetColumnStoredPlain(branch) || !resolvePolicies(branch).filter) return null
  switch (branch.type) {
    case 'text':
      return 'text'
    case 'relation':
      return branch.multiple ? null : 'text'
    case 'number':
      return 'number'
    case 'date':
      return branch.format === 'date' ? 'day' : 'instant'
    case 'boolean':
      return 'boolean'
    case 'tags':
      return 'tags'
    default:
      return null
  }
}

/** How a column is compared, or null when it cannot be filtered. */
export function widgetFilterKind(seed: Seed, alias: string): WidgetFilterKind | null {
  return filterKind(seed, alias)
}

export function widgetFilterOperators(kind: WidgetFilterKind): readonly WidgetFilterOperator[] {
  return [...KIND_OPERATORS[kind], ...EMPTINESS_OPERATORS]
}

/** Fields in seed order, then the system columns. */
export function filterableWidgetColumns(seed: Seed, actor?: ActorContext): string[] {
  const aliases = new Set([...seed.branches.map((branch) => branch.alias), ...WIDGET_SYSTEM_COLUMNS])
  return [...aliases].filter((alias) => filterKind(seed, alias, actor) !== null)
}

/** The other columns a filter on `column` can be compared with. A calendar day never meets a moment. */
export function comparableWidgetColumns(seed: Seed, column: string, actor?: ActorContext): string[] {
  const kind = filterKind(seed, column, actor)
  if (kind === null || kind === 'tags') return []
  return filterableWidgetColumns(seed, actor).filter(
    (alias) => alias !== column && filterKind(seed, alias, actor) === kind,
  )
}

const RELATIVE_DAY = /^\{\{\s*today(?:\s*([+-])\s*(\d{1,4}))?\s*\}\}$/

/** `{{today+7}}` → 7; null when the text is not a day relative to today. */
export function parseRelativeDay(text: string): number | null {
  const match = RELATIVE_DAY.exec(text)
  if (!match) return null
  const magnitude = Number(match[2] ?? 0)
  if (magnitude > MAX_RELATIVE_DAYS) return null
  return match[1] === '-' && magnitude > 0 ? -magnitude : magnitude
}

export function formatRelativeDay(offsetDays: number): string {
  if (offsetDays === 0) return '{{today}}'
  return `{{today${offsetDays > 0 ? '+' : '-'}${Math.abs(offsetDays)}}}`
}

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/

function isCalendarDay(text: string): boolean {
  if (!CALENDAR_DAY.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
}

export type WidgetFilterIssueCode = 'missing_option' | 'invalid_value' | 'unknown_column' | 'unusable_column'

export interface WidgetFilterIssue {
  /** Dotted path inside the filter, e.g. `compare.column`. */
  path: string
  code: WidgetFilterIssueCode
  expected: string
  value: unknown
  /** English sentence saying what is wrong. */
  problem: string
  suggestion?: string
}

const quote = (value: unknown) => JSON.stringify(value)

function issue(
  path: string,
  code: WidgetFilterIssueCode,
  expected: string,
  value: unknown,
  problem: string,
  suggestion?: string,
): WidgetFilterIssue {
  return { path, code, expected, value, problem, ...(suggestion ? { suggestion } : {}) }
}

/** A field the caller cannot see answers like one that does not exist. */
function columnIssue(
  path: string,
  seed: Seed,
  alias: string,
  usable: readonly string[],
  required: string,
  actor?: ActorContext,
): WidgetFilterIssue {
  const exists = isWidgetColumnExposed(seed, alias, actor)
  return issue(
    path,
    exists ? 'unusable_column' : 'unknown_column',
    `${required} of '${seed.slug}': ${usable.join(', ')}`,
    alias,
    exists ? `'${alias}' of '${seed.slug}' is not ${required}.` : `'${alias}' is not a field of '${seed.slug}'.`,
    suggestName(alias, usable),
  )
}

const VALUE_DESCRIPTIONS: Record<Exclude<WidgetFilterKind, 'number' | 'boolean'>, string> = {
  text: 'a non-empty string',
  tags: 'a non-empty string',
  day: 'a date as YYYY-MM-DD',
  instant: 'a date as YYYY-MM-DD',
}

function valueIssue(kind: WidgetFilterKind, value: string | number | boolean): WidgetFilterIssue | null {
  if (kind === 'number' || kind === 'boolean') {
    if (typeof value === kind) return null
    return issue('compare.value', 'invalid_value', `a ${kind}`, value, `${quote(value)} is not a ${kind}.`)
  }
  const expected = VALUE_DESCRIPTIONS[kind]
  if (value === '') return issue('compare.value', 'missing_option', expected, value, 'a value is required.')
  const fits = typeof value === 'string' && (kind === 'day' || kind === 'instant' ? isCalendarDay(value) : true)
  return fits ? null : issue('compare.value', 'invalid_value', expected, value, `${quote(value)} is not ${expected}.`)
}

/** The semantic rules, once: the save, the home and the widget route all call it. */
export function checkWidgetFilter(seed: Seed, filter: WidgetFilter, actor?: ActorContext): WidgetFilterIssue[] {
  const { column, op, compare } = filter
  const kind = filterKind(seed, column, actor)
  if (kind === null) {
    return [columnIssue('column', seed, column, filterableWidgetColumns(seed, actor), 'a field that can be filtered', actor)]
  }

  const operators = widgetFilterOperators(kind)
  if (!operators.includes(op)) {
    const expected = `one of: ${operators.join(', ')}`
    return [issue('op', 'invalid_value', expected, op, `'${op}' does not apply to '${column}', expected ${expected}.`)]
  }

  if (EMPTINESS_OPERATORS.includes(op)) {
    return compare ? [issue('compare', 'invalid_value', 'nothing', compare, `'${op}' compares with nothing.`)] : []
  }
  if (!compare) {
    return [issue('compare', 'missing_option', 'what to compare with', undefined, 'a value to compare with is required.')]
  }

  if (compare.kind === 'value') {
    const wrong = valueIssue(kind, compare.value)
    return wrong ? [wrong] : []
  }

  if (compare.kind === 'date') {
    if (kind !== 'day' && kind !== 'instant') {
      return [issue('compare.kind', 'invalid_value', 'a fixed value or a field', 'date', `'${column}' is not a date.`)]
    }
    if (parseRelativeDay(compare.expression) !== null) return []
    const expected = `{{today}}, {{today+N}} or {{today-N}} with N up to ${MAX_RELATIVE_DAYS}`
    const code = compare.expression === '' ? 'missing_option' : 'invalid_value'
    return [issue('compare.expression', code, expected, compare.expression, `expected ${expected}.`)]
  }

  if (kind === 'tags' || op === 'contains') {
    return [issue('compare.kind', 'invalid_value', 'a fixed value', 'field', `'${op}' cannot compare with another field.`)]
  }
  const comparable = comparableWidgetColumns(seed, column, actor)
  if (comparable.includes(compare.column)) return []
  const required = `another field comparable with '${column}'`
  return [columnIssue('compare.column', seed, compare.column, comparable, required, actor)]
}
