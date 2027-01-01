// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Branch, BranchType } from '../types.js'
import { isEffectivelyEmpty } from './emptiness.js'
import { isLocaleDictionary, isLocalizedBranch } from '../localization/localization.js'
import { isPlainObject } from './primitives.js'

/** Branch types whose value is a JSON document of named sub-fields (`fields`). */
export const COMPOSITE_BRANCH_TYPES: ReadonlySet<BranchType> = new Set<BranchType>(['repeater', 'group'])

/** Types a sub-field of a composite branch may NOT have: no nesting, no foreign keys. */
export const SUBFIELD_DISALLOWED_TYPES: ReadonlySet<BranchType> = new Set<BranchType>(['repeater', 'group', 'relation'])

/**
 * Whether a branch stores a JSON document of named sub-fields (`repeater` or `group`).
 *
 * @param branch - Any object carrying a branch `type`.
 * @returns True for composite branches.
 */
export function isCompositeBranch(branch: Pick<Branch, 'type'>): boolean {
  return COMPOSITE_BRANCH_TYPES.has(branch.type)
}

/**
 * True for a non-empty object none of whose keys is a declared sub-field, such as a misspelt or renamed one.
 * {@link isGroupValueEmpty} reads it as empty, so a write has to refuse it first.
 *
 * @param value - The raw group value.
 * @param fields - The group's declared sub-fields.
 * @returns True when the value holds unrecognised keys only.
 */
export function hasOnlyUnknownKeys(value: unknown, fields: readonly Branch[]): boolean {
  if (!isPlainObject(value)) return false
  const keys = Object.keys(value)
  return keys.length > 0 && !fields.some((sub) => keys.includes(sub.alias))
}

/**
 * True when a `group` value carries nothing: null, undefined, '' or a plain object whose every DECLARED sub-field
 * is effectively empty. Next to other sub-fields, a boolean counts as empty when it is `false`, so a form left
 * blank with a switched-off toggle does not make an optional group "present"; in a group of booleans only, `false`
 * is a value. A localized sub-field holding a locale
 * dictionary is empty when every translation in it is.
 *
 * Anything that is not a plain object (array, number, non-empty string, boolean) is NOT empty, so the schema can
 * report the wrong type instead of swallowing it.
 *
 * @param value - The raw group value.
 * @param fields - The group's declared sub-fields.
 * @returns True when the group is effectively absent.
 */
export function isGroupValueEmpty(value: unknown, fields: readonly Branch[]): boolean {
  if (value === null || value === undefined || value === '') return true
  if (!isPlainObject(value)) return false
  const falseIsBlank = fields.some((sub) => sub.type !== 'boolean')
  return fields.every((sub) => {
    const subValue = Object.hasOwn(value, sub.alias) ? value[sub.alias] : undefined
    if (isLocalizedBranch(sub) && isLocaleDictionary(subValue)) {
      return Object.values(subValue).every((translation) => isEffectivelyEmpty(translation, sub.type))
    }
    return isEffectivelyEmpty(subValue, sub.type) || (falseIsBlank && sub.type === 'boolean' && subValue === false)
  })
}
