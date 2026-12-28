// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * @module Engine/Validation/MergedComposites
 *
 * Checks on writes to groups and repeaters with localized sub-fields that the schema cannot run, because they
 * need the stored value.
 */

import type { Branch, Seed } from '../types.js'
import { asLocaleDictionary, isLocalizedBranch, type LocaleConfig } from '../localization/localization.js'
import { hasLocalizedSubFields } from '../localization/localized-fields.js'
import { SUBFIELD_DISALLOWED_TYPES } from './composite-branch.js'
import { isEffectivelyEmpty } from './emptiness.js'
import { MAX_VALIDATION_ISSUES } from './limits.js'
import type { ValidationDetail } from './index.js'
import { isPlainObject } from './primitives.js'
import { REPEATER_ROW_ID_KEY } from './repeater-rows.js'

type ValueObject = Record<string, unknown>

/** The default-locale translation of a localized sub-field's value. */
function defaultTranslation(sub: Branch, value: unknown, config: LocaleConfig): unknown {
  const dictionary = asLocaleDictionary(sub, value, config)
  return isPlainObject(dictionary) ? dictionary[config.defaultLocale] : undefined
}

/** Plain-object rows of a list, keyed by their `_id`. */
function rowsById(rows: unknown): Map<unknown, ValueObject> {
  const byId = new Map<unknown, ValueObject>()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (isPlainObject(row) && typeof row[REPEATER_ROW_ID_KEY] === 'string') byId.set(row[REPEATER_ROW_ID_KEY], row)
  }
  return byId
}

function emptyRequiredIssue(field: string, expected: string): ValidationDetail {
  return { field, expected, received: 'empty', message: `Field '${field}' cannot be empty for update` }
}

function subFieldIssues(
  branch: Branch,
  path: string,
  stored: unknown,
  merged: ValueObject,
  config: LocaleConfig,
): ValidationDetail[] {
  const issues: ValidationDetail[] = []
  for (const sub of branch.fields ?? []) {
    if (!sub.requiredOnUpdate || SUBFIELD_DISALLOWED_TYPES.has(sub.type)) continue
    const localized = isLocalizedBranch(sub)
    const value = localized ? defaultTranslation(sub, merged[sub.alias], config) : merged[sub.alias]
    if (!isEffectivelyEmpty(value, sub.type)) continue
    // A default translation the stored value already lacked was not lost by this write.
    if (localized && isPlainObject(stored) && isEffectivelyEmpty(defaultTranslation(sub, stored[sub.alias], config), sub.type)) {
      continue
    }
    issues.push(emptyRequiredIssue(`${path}.${sub.alias}`, 'non-empty(required)'))
  }
  return issues
}

/**
 * Required-field issues of the groups and repeater rows with localized sub-fields in `merged` (the output of `mergeLocalizedFields`
 * on an update). Such a write is partial, so only the merged value tells whether it is complete. A default translation already
 * missing in `stored` is not reported: the write did not cause it. At most {@link MAX_VALIDATION_ISSUES} are listed.
 */
export function mergedCompositeIssues(
  seed: Pick<Seed, 'branches'>,
  stored: Record<string, unknown> | null,
  merged: Record<string, unknown>,
  config: LocaleConfig | undefined,
): ValidationDetail[] {
  if (!config) return []
  const issues: ValidationDetail[] = []
  for (const branch of seed.branches) {
    const value = merged[branch.alias]
    if (!hasLocalizedSubFields(branch) || value === undefined) continue
    const storedValue = stored?.[branch.alias]

    if (branch.type === 'group') {
      if (value === null) {
        if (branch.requiredOnUpdate) issues.push(emptyRequiredIssue(branch.alias, 'required-field'))
      } else if (isPlainObject(value)) {
        issues.push(...subFieldIssues(branch, branch.alias, storedValue, value, config))
      }
    } else if (Array.isArray(value)) {
      const storedRows = rowsById(storedValue)
      value.forEach((row: unknown, index) => {
        if (!isPlainObject(row)) return
        const storedRow = storedRows.get(row[REPEATER_ROW_ID_KEY])
        issues.push(...subFieldIssues(branch, `${branch.alias}[${index}]`, storedRow, row, config))
      })
    }
  }
  return issues.slice(0, MAX_VALIDATION_ISSUES)
}

/** True when the row holds a translation in a language other than the default, registered or not. */
function hasTranslations(branch: Branch, row: ValueObject, config: LocaleConfig): boolean {
  return (branch.fields ?? []).filter(isLocalizedBranch).some((sub) => {
    const dictionary = asLocaleDictionary(sub, row[sub.alias], config)
    if (!isPlainObject(dictionary)) return false
    return Object.entries(dictionary).some(
      ([locale, translation]) => locale !== config.defaultLocale && !isEffectivelyEmpty(translation, sub.type),
    )
  })
}

/**
 * Issues of repeater writes that would silently drop translations: rows sent without `_id` while a stored row
 * holding a non-default translation is missing. Reads the raw `written` payload, before ids are minted. At most
 * {@link MAX_VALIDATION_ISSUES} are listed.
 */
export function ambiguousRowIssues(
  seed: Pick<Seed, 'branches'>,
  stored: Record<string, unknown> | null,
  written: Record<string, unknown>,
  config: LocaleConfig | undefined,
): ValidationDetail[] {
  if (!config) return []
  const issues: ValidationDetail[] = []
  for (const branch of seed.branches) {
    const rows = written[branch.alias]
    const storedRows = stored?.[branch.alias]
    if (branch.type !== 'repeater' || !hasLocalizedSubFields(branch)) continue
    if (!Array.isArray(rows) || !Array.isArray(storedRows)) continue

    const sentIds = new Set(rowsById(rows).keys())
    const dropsTranslations = storedRows.some(
      (row: unknown) => isPlainObject(row) && !sentIds.has(row[REPEATER_ROW_ID_KEY]) && hasTranslations(branch, row, config),
    )
    if (!dropsTranslations) continue

    rows.forEach((row: unknown, index) => {
      if (!isPlainObject(row)) return
      const id = row[REPEATER_ROW_ID_KEY]
      if (id !== undefined && id !== null && id !== '') return
      issues.push({
        field: `${branch.alias}[${index}].${REPEATER_ROW_ID_KEY}`,
        expected: 'row-id',
        received: 'missing',
        message: `Send '${REPEATER_ROW_ID_KEY}' for every row of '${branch.alias}': a stored row with translations is missing`,
      })
    })
  }
  return issues.slice(0, MAX_VALIDATION_ISSUES)
}
