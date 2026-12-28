// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * @module Engine/Validation/PublishRequirements
 *
 * Required-field check of a draft at the moment it goes live. Saving a draft skips it on purpose.
 */

import type { Branch, Seed } from '../types.js'
import { asLocaleDictionary, isLocalizedBranch, type LocaleConfig } from '../localization/localization.js'
import { isGroupValueEmpty, SUBFIELD_DISALLOWED_TYPES } from './composite-branch.js'
import { isEffectivelyEmpty } from './emptiness.js'
import type { ValidationDetail } from './index.js'
import { MAX_VALIDATION_ISSUES } from './limits.js'
import { isPlainObject } from './primitives.js'
import { REPEATER_ROW_ID_KEY } from './repeater-rows.js'

/** What {@link publishRequirementIssues} judges: stored values, not a request payload. */
export interface PublishCandidate {
  /** Values of the live entry. */
  live: Record<string, unknown>
  /** Values of the pending draft, `null` when the entry itself is the draft. */
  draft: Record<string, unknown> | null
  /** True when the entry is already published: the draft is then an update of it, otherwise its creation. */
  isPublished: boolean
}

/** A localized value counts as present when its default translation is. */
function isValueMissing(branch: Branch, value: unknown, config: LocaleConfig | undefined): boolean {
  if (!config || !isLocalizedBranch(branch)) return isEffectivelyEmpty(value, branch.type)
  const dictionary = asLocaleDictionary(branch, value, config)
  return !isPlainObject(dictionary) || isEffectivelyEmpty(dictionary[config.defaultLocale], branch.type)
}

/**
 * The required fields that would be empty once the draft is live. The rules are those of the equivalent direct
 * write: `requiredOnCreate` for the first publication, `requiredOnUpdate` afterwards. A draft may never clear a
 * field required on create, whose column does not accept an empty value.
 *
 * On an update, a default translation the live entry already lacks is not reported: the draft did not remove it.
 *
 * @returns One issue per missing field, with paths such as `cover.alt` and `gallery[0].image`, at most
 *   {@link MAX_VALIDATION_ISSUES}; empty when complete.
 */
export function publishRequirementIssues(
  seed: Pick<Seed, 'branches'>,
  candidate: PublishCandidate,
  config: LocaleConfig | undefined,
): ValidationDetail[] {
  const { live, isPublished } = candidate
  const draft = candidate.draft ?? {}
  const issues: ValidationDetail[] = []

  /** `liveParent` holds the live value of `branch`; undefined when the group or row is new in the draft. */
  const report = (branch: Branch, field: string, value: unknown, liveParent: Record<string, unknown> | undefined) => {
    if (!isValueMissing(branch, value, config)) return
    const lackedTranslation = config && isLocalizedBranch(branch) && liveParent && isValueMissing(branch, liveParent[branch.alias], config)
    if (isPublished && lackedTranslation) return
    issues.push({
      field,
      expected: 'required-field',
      received: 'empty',
      message: `Field '${field}' is required to publish`,
    })
  }
  const isSubRequired = (sub: Branch) =>
    !SUBFIELD_DISALLOWED_TYPES.has(sub.type) && (isPublished ? sub.requiredOnUpdate : sub.requiredOnCreate)
  const reportSubFields = (branch: Branch, path: string, value: Record<string, unknown>, liveValue: unknown) => {
    const liveParent = isPlainObject(liveValue) ? liveValue : undefined
    for (const sub of (branch.fields ?? []).filter(isSubRequired)) {
      report(sub, `${path}.${sub.alias}`, value[sub.alias], liveParent)
    }
  }

  for (const branch of seed.branches) {
    const { alias } = branch
    const isDrafted = Object.hasOwn(draft, alias)
    const value = isDrafted ? draft[alias] : live[alias]
    const isRequired = isPublished
      ? branch.requiredOnUpdate || (branch.requiredOnCreate && isDrafted)
      : branch.requiredOnCreate

    if (branch.type === 'group') {
      if (!isGroupValueEmpty(value, branch.fields ?? [])) {
        if (isPlainObject(value)) reportSubFields(branch, alias, value, live[alias])
      } else if (isRequired) {
        report(branch, alias, null, live)
      }
      continue
    }
    if (isRequired) report(branch, alias, value, live)
    if (branch.type === 'repeater' && Array.isArray(value)) {
      const liveRows: unknown[] = Array.isArray(live[alias]) ? live[alias] : []
      value.forEach((row: unknown, index) => {
        if (!isPlainObject(row)) return
        const rowId = row[REPEATER_ROW_ID_KEY]
        const liveRow = rowId === undefined
          ? undefined
          : liveRows.find((stored) => isPlainObject(stored) && stored[REPEATER_ROW_ID_KEY] === rowId)
        reportSubFields(branch, `${alias}[${index}]`, row, liveRow)
      })
    }
  }
  return issues.slice(0, MAX_VALIDATION_ISSUES)
}
