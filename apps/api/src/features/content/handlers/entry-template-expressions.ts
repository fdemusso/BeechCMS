// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isLocalizedBranch, type Branch, type Seed, type ValidationDetail } from '@beechcms/core'
import {
  containsDateExpression,
  formatDateExpression,
  scanTemplateText,
  type DateExpressionClock,
  type DateExpressionPrecision,
  type TemplateTextScan,
} from '../../../shared/template-grammar/date-expressions'

/** `ValidationDetail.expected` values for expression problems (the 400 `content-validation-failed` errors[]). */
export const ENTRY_TEMPLATE_EXPRESSION_EXPECTED = {
  /** Malformed placeholder, or a key that is not a date expression. `received` = the offending fragment. */
  SYNTAX: 'entry-template-expression',
  /** A date expression in a field type that takes none. `received` = the branch type. */
  FIELD: 'entry-template-expression-field',
  /** A date field whose value holds an expression plus other text. `received` = 'text'. */
  WHOLE_VALUE: 'entry-template-expression-whole-value',
} as const

export interface EntryTemplateExpressionResolution {
  /** Alias-keyed values with every expression replaced; a value (or locale) that cannot resolve is left out. */
  values: Record<string, unknown>
  /** One detail per value or locale left out; `field` is `alias` or `alias.locale` (the engine's path shape). */
  issues: ValidationDetail[]
  /** Aliases whose value held `{{` in a text or date field and was rewritten. Save stores these as sent. */
  rewritten: string[]
}

type TextResolution = { ok: true; value: string } | { ok: false; issue: ValidationDetail }

const EXPRESSION_OPENER = '{{'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function syntaxIssue(field: string, source: string): ValidationDetail {
  return {
    field,
    expected: ENTRY_TEMPLATE_EXPRESSION_EXPECTED.SYNTAX,
    received: source,
    message: `Invalid date expression '${source}'. Use {{today}}, {{today+N}}, {{today-N}} or {{now}}, and \\{{ for a literal.`,
  }
}

function fieldIssue(field: string, branchType: string): ValidationDetail {
  return {
    field,
    expected: ENTRY_TEMPLATE_EXPRESSION_EXPECTED.FIELD,
    received: branchType,
    message: `Date expressions are only allowed in text and date fields, not '${branchType}'.`,
  }
}

function wholeValueIssue(field: string): ValidationDetail {
  return {
    field,
    expected: ENTRY_TEMPLATE_EXPRESSION_EXPECTED.WHOLE_VALUE,
    received: 'text',
    message: 'A date field takes a date expression as its whole value, with no other text.',
  }
}

function resolveTextValue(field: string, text: string, clock: DateExpressionClock): TextResolution {
  const scan = scanTemplateText(text)
  if (!scan.ok) return { ok: false, issue: syntaxIssue(field, scan.source) }

  const resolved = scan.segments
    .map((segment) => (segment.kind === 'literal' ? segment.text : formatDateExpression(segment.key, 'instant', clock)))
    .join('')
  return { ok: true, value: resolved }
}

function resolveDateValue(
  field: string,
  text: string,
  precision: DateExpressionPrecision,
  clock: DateExpressionClock,
): TextResolution {
  const scan: TemplateTextScan = scanTemplateText(text)
  if (!scan.ok) return { ok: false, issue: syntaxIssue(field, scan.source) }

  const expressions = scan.segments.flatMap((segment) => (segment.kind === 'expression' ? [segment] : []))
  const hasOtherText = scan.segments.some((segment) => segment.kind === 'literal' && segment.text.trim() !== '')
  const [expression] = expressions
  if (!expression || expressions.length !== 1 || hasOtherText) return { ok: false, issue: wholeValueIssue(field) }

  return { ok: true, value: formatDateExpression(expression.key, precision, clock) }
}

function holdsDateExpression(value: unknown): boolean {
  if (typeof value === 'string') return containsDateExpression(value)
  if (Array.isArray(value)) return value.some(holdsDateExpression)
  if (isPlainObject(value)) return Object.values(value).some(holdsDateExpression)
  return false
}

interface ResolvedValue {
  /** `undefined` when the value is left out. */
  value: unknown
  issues: ValidationDetail[]
  rewritten: boolean
}

function resolveLocalizedText(alias: string, dictionary: Record<string, unknown>, clock: DateExpressionClock): ResolvedValue {
  const kept: Record<string, unknown> = {}
  const issues: ValidationDetail[] = []
  let rewritten = false

  for (const [locale, localeValue] of Object.entries(dictionary)) {
    if (typeof localeValue !== 'string' || !localeValue.includes(EXPRESSION_OPENER)) {
      kept[locale] = localeValue
      continue
    }
    rewritten = true
    const resolution = resolveTextValue(`${alias}.${locale}`, localeValue, clock)
    if (resolution.ok) kept[locale] = resolution.value
    else issues.push(resolution.issue)
  }

  const everyLocaleDropped = issues.length > 0 && Object.keys(kept).length === 0
  return { value: everyLocaleDropped ? undefined : kept, issues, rewritten }
}

function resolveBranchValue(branch: Branch, value: unknown, clock: DateExpressionClock): ResolvedValue {
  const unchanged: ResolvedValue = { value, issues: [], rewritten: false }

  if (branch.type === 'text') {
    if (isLocalizedBranch(branch)) {
      return isPlainObject(value) ? resolveLocalizedText(branch.alias, value, clock) : unchanged
    }
    if (typeof value !== 'string' || !value.includes(EXPRESSION_OPENER)) return unchanged
    const resolution = resolveTextValue(branch.alias, value, clock)
    return resolution.ok
      ? { value: resolution.value, issues: [], rewritten: true }
      : { value: undefined, issues: [resolution.issue], rewritten: false }
  }

  if (branch.type === 'date') {
    if (typeof value !== 'string' || !value.includes(EXPRESSION_OPENER)) return unchanged
    const precision = branch.format === 'datetime' ? 'instant' : 'date'
    const resolution = resolveDateValue(branch.alias, value, precision, clock)
    return resolution.ok
      ? { value: resolution.value, issues: [], rewritten: true }
      : { value: undefined, issues: [resolution.issue], rewritten: false }
  }

  return holdsDateExpression(value)
    ? { value: undefined, issues: [fieldIssue(branch.alias, branch.type)], rewritten: false }
    : unchanged
}

/**
 * Replaces date expressions (`{{today}}`, `{{today±N}}`, `{{now}}`) in alias-keyed template values.
 * Used at save, where any issue refuses the write, and at use, where an issue drops the value.
 * Pure and deterministic for the same values and clock; aliases the seed lacks pass through for the caller's field check.
 */
export function resolveEntryTemplateExpressions(
  seed: Seed,
  values: Record<string, unknown>,
  clock: DateExpressionClock,
): EntryTemplateExpressionResolution {
  const resolved: Record<string, unknown> = {}
  const issues: ValidationDetail[] = []
  const rewritten: string[] = []

  for (const [alias, value] of Object.entries(values)) {
    const branch = seed.branches.find((candidate) => candidate.alias === alias)
    if (!branch) {
      resolved[alias] = value
      continue
    }

    const result = resolveBranchValue(branch, value, clock)
    issues.push(...result.issues)
    if (result.rewritten) rewritten.push(alias)
    if (result.value !== undefined) resolved[alias] = result.value
  }

  return { values: resolved, issues, rewritten }
}
