// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { z } from 'zod'
import { suggestName } from '../engine/seeds/closest-names.js'
import type { Seed } from '../engine/types.js'
import type { DashboardLayout, DashboardWidgetInstance } from './dashboard-layout.js'
import {
  isWidgetColumnExposed,
  isWidgetColumnUsable,
  usableWidgetColumns,
  type WidgetColumnRole,
} from './widget-columns.js'
import { statWidgetConfigSchema, widgetFormulaSchema } from './widget-config-schemas.js'
import { CORE_WIDGET_CONTRACTS, isCoreWidgetType, type WidgetColumnUse } from './widget-contract.js'
import { checkWidgetFilter, type WidgetFilter } from './widget-filters.js'
import { LOCKED_WIDGET_TYPE } from './widget-requirements.js'

export type WidgetConfigIssueCode =
  | 'unknown_type'
  | 'unknown_option'
  | 'missing_option'
  | 'invalid_value'
  | 'unknown_column'
  | 'unusable_column'

export interface WidgetConfigIssue {
  widgetId: string
  widgetType: string
  code: WidgetConfigIssueCode
  /** Dotted path inside `config`, e.g. `formula.column`; '' for `unknown_type`. */
  option: string
  expected: string
  /** JSON of the value, cut at 80 characters; '' when missing. */
  received: string
  /** English, complete on its own. */
  message: string
  suggestion?: string
}

export interface DashboardWidgetsCheck {
  issues: WidgetConfigIssue[]
  unchecked: DashboardWidgetInstance[]
}

type CheckedWidget = Pick<DashboardWidgetInstance, 'id' | 'type' | 'config'>
type ZodIssue = z.core.$ZodIssue
interface IssueDetails {
  code: WidgetConfigIssueCode
  option: string
  expected: string
  value: unknown
  /** The sentence after "option '…':". */
  problem: string
  suggestion?: string
}

const MAX_RECEIVED_LENGTH = 80

function describeReceived(value: unknown): string {
  if (value === undefined) return ''
  return (JSON.stringify(value) ?? String(value)).slice(0, MAX_RECEIVED_LENGTH)
}

function toIssue(widget: CheckedWidget, details: IssueDetails): WidgetConfigIssue {
  const { code, option, expected, value, problem, suggestion } = details
  const subject = `Widget '${widget.id}' (${widget.type})${option ? `, option '${option}'` : ''}`
  return {
    widgetId: widget.id,
    widgetType: widget.type,
    code,
    option,
    expected,
    received: describeReceived(value),
    message: `${subject}: ${problem}${suggestion ? ` Did you mean '${suggestion}'?` : ''}`,
    ...(suggestion ? { suggestion } : {}),
  }
}

function valueAt(source: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce<unknown>(
    (current, key) =>
      typeof current === 'object' && current !== null ? (current as Record<PropertyKey, unknown>)[key] : undefined,
    source,
  )
}

/** The option names accepted beside an unknown one: of the widget itself, or of the chosen formula. */
function knownOptions(widget: CheckedWidget, path: readonly PropertyKey[]): string[] {
  if (path[0] === 'filters') {
    if (path.length === 2) return ['column', 'op', 'compare']
    const kind = valueAt(widget.config, [...path, 'kind'])
    return kind === 'date' ? ['kind', 'expression'] : kind === 'field' ? ['kind', 'column'] : ['kind', 'value']
  }
  if (path.length === 0) {
    const schema = CORE_WIDGET_CONTRACTS[widget.type as keyof typeof CORE_WIDGET_CONTRACTS].configSchema
    return Object.keys((schema as unknown as typeof statWidgetConfigSchema).shape)
  }
  const op = valueAt(widget.config, [...path, 'op'])
  const variant = widgetFormulaSchema.options.find((candidate) => candidate.shape.op.value === op)
  return variant ? Object.keys(variant.shape) : []
}

function expectedOf(issue: ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      return issue.expected
    case 'invalid_value':
      return `one of: ${issue.values.map(String).join(', ')}`
    case 'invalid_union':
      return 'options' in issue && Array.isArray(issue.options)
        ? `one of: ${issue.options.map(String).join(', ')}`
        : 'a non-empty string, a number, a boolean or null'
    case 'too_small':
      if (issue.origin === 'string' && issue.minimum === 1) return 'a non-empty string'
      return `at least ${issue.minimum}${unitOf(issue.origin)}`
    case 'too_big':
      return `at most ${issue.maximum}${unitOf(issue.origin)}`
    default:
      return issue.message
  }
}

function unitOf(origin: string): string {
  if (origin === 'string') return ' characters'
  if (origin === 'array') return ' items'
  return ''
}

function schemaIssues(widget: CheckedWidget, issue: ZodIssue): WidgetConfigIssue[] {
  if (issue.code === 'unrecognized_keys') {
    const candidates = knownOptions(widget, issue.path)
    return issue.keys.map((key) =>
      toIssue(widget, {
        code: 'unknown_option',
        option: [...issue.path, key].join('.'),
        expected: `one of: ${candidates.join(', ')}`,
        value: valueAt(widget.config, [...issue.path, key]),
        problem: 'this widget has no such option.',
        suggestion: suggestName(key, candidates),
      }),
    )
  }

  const option = issue.path.join('.')
  const value = valueAt(widget.config, issue.path)
  const expected = expectedOf(issue)
  const missing = value === undefined || value === ''
  return [
    toIssue(widget, {
      code: missing ? 'missing_option' : 'invalid_value',
      option,
      expected,
      value,
      problem: missing ? 'a value is required.' : `${describeReceived(value)} is not accepted, expected ${expected}.`,
    }),
  ]
}

/** The columns a config names. Read only after its schema passed, so the shapes are known. */
function columnUses(type: string, config: Record<string, unknown>): WidgetColumnUse[] {
  const uses: WidgetColumnUse[] = []
  const add = (option: string, alias: unknown, role: WidgetColumnRole) => {
    if (typeof alias === 'string') uses.push({ option, alias, role })
  }

  const formula = config.formula as Record<string, unknown> | undefined
  if (formula) {
    add('formula.column', formula.column, formula.op === 'countWhere' ? 'match' : 'number')
    add('formula.numeratorColumn', formula.numeratorColumn, 'number')
    add('formula.denominatorColumn', formula.denominatorColumn, 'number')
  }
  add('groupColumn', config.groupColumn, 'date')
  if (type === 'core/pie-chart' || type === 'core/percentage-bar') add('column', config.column, 'group')
  if (Array.isArray(config.columns)) {
    config.columns.forEach((alias, index) => add(`columns.${index}`, alias, 'display'))
  }
  add('orderByColumn', config.orderByColumn, 'sort')
  return uses
}

/** Options of the statistic that only work on a content type. A site-wide number ignores them. */
const STAT_SEED_OPTIONS = ['formula', 'window', 'filters', 'trendStyle', 'lowerIsBetter', 'prefix', 'suffix', 'target']

const ROLE_DESCRIPTIONS: Record<WidgetColumnRole, string> = {
  number: 'a number field',
  date: 'a date column',
  group: 'a field that can be grouped',
  match: 'a field that can be matched',
  display: 'a field that can be shown',
  sort: 'a sortable column',
}

function columnIssue(widget: CheckedWidget, seed: Seed, use: WidgetColumnUse): WidgetConfigIssue | null {
  const { option, alias, role } = use
  if (isWidgetColumnUsable(seed, alias, role)) return null

  const usable = usableWidgetColumns(seed, role)
  const expected = `${ROLE_DESCRIPTIONS[role]} of '${seed.slug}': ${usable.join(', ')}`
  // A field the caller cannot see answers like one that does not exist.
  const exists = isWidgetColumnExposed(seed, alias)
  return toIssue(widget, {
    code: exists ? 'unusable_column' : 'unknown_column',
    option,
    expected,
    value: alias,
    problem: exists
      ? `'${alias}' of '${seed.slug}' is not ${ROLE_DESCRIPTIONS[role]}.`
      : `'${alias}' is not a field of '${seed.slug}'.`,
    suggestion: suggestName(alias, usable),
  })
}

function matchValueIssue(widget: CheckedWidget, seed: Seed): WidgetConfigIssue | null {
  const formula = widget.config.formula as { op?: unknown; column?: unknown; value?: unknown } | undefined
  if (formula?.op !== 'countWhere' || formula.value === null) return null

  const { value } = formula
  const type = seed.branches.find((branch) => branch.alias === formula.column)?.type
  const isNumeric = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value)))
  const expected = type === 'boolean' && typeof value !== 'boolean' ? 'a boolean' : type === 'number' && !isNumeric ? 'a number' : null
  if (expected === null) return null

  return toIssue(widget, {
    code: 'invalid_value',
    option: 'formula.value',
    expected,
    value,
    problem: `${describeReceived(value)} does not fit '${String(formula.column)}', expected ${expected}.`,
  })
}

function filterIssues(widget: CheckedWidget, seed: Seed): WidgetConfigIssue[] {
  const filters = (widget.config.filters ?? []) as WidgetFilter[]
  return filters.flatMap((filter, index) =>
    checkWidgetFilter(seed, filter).map(({ path, ...found }) =>
      toIssue(widget, { ...found, option: `filters.${index}.${path}` }),
    ),
  )
}

/** `seeds` null = schema not loaded: options are checked, columns are not. */
export function checkWidgetConfig(widget: CheckedWidget, seeds: readonly Seed[] | null): WidgetConfigIssue[] {
  const { type } = widget
  if (type === LOCKED_WIDGET_TYPE || !type.startsWith('core/')) return []

  if (!isCoreWidgetType(type)) {
    const candidates = Object.keys(CORE_WIDGET_CONTRACTS)
    return [
      toIssue(widget, {
        code: 'unknown_type',
        option: '',
        expected: `one of: ${candidates.join(', ')}`,
        value: type,
        problem: 'there is no built-in widget of this type.',
        suggestion: suggestName(type, candidates),
      }),
    ]
  }

  const { available, configSchema } = CORE_WIDGET_CONTRACTS[type]
  if (!available) return []

  const config = widget.config ?? {}
  const checked = { ...widget, config }
  const parsed = configSchema.safeParse(config)
  const issues = parsed.success ? [] : parsed.error.issues.flatMap((issue) => schemaIssues(checked, issue))

  const ignored = type === 'core/stat' && config.seedSlug === undefined ? STAT_SEED_OPTIONS.filter((option) => config[option] !== undefined) : []
  if (ignored.length > 0) {
    issues.push(
      toIssue(checked, {
        code: 'missing_option',
        option: 'seedSlug',
        expected: 'the slug of a content type',
        value: undefined,
        problem: `a content type is required: without it these options would be ignored: ${ignored.join(', ')}.`,
      }),
    )
  }

  // A seed that is not in the list is left to the layout validation and the locked-widget rules.
  const seed = seeds?.find((candidate) => candidate.slug === config.seedSlug)
  if (!parsed.success || !seed) return issues

  const columns = columnUses(type, config).flatMap((use) => columnIssue(checked, seed, use) ?? [])
  issues.push(...columns)
  const value = columns.length === 0 ? matchValueIssue(checked, seed) : null
  if (value) issues.push(value)
  issues.push(...filterIssues(checked, seed))
  return issues
}

export function checkDashboardWidgets(layout: DashboardLayout, seeds: readonly Seed[] | null): DashboardWidgetsCheck {
  const widgets = layout.pages.flatMap((page) =>
    page.sections.flatMap((section) => section.columns.flatMap((column) => column.widgets)),
  )
  return {
    issues: widgets.flatMap((widget) => checkWidgetConfig(widget, seeds)),
    unchecked: widgets.filter((widget) => !widget.type.startsWith('core/')),
  }
}
