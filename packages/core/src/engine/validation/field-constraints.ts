// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Branch, BranchType, TextFieldOptions } from '../types.js'

/** Longest `textOptions.pattern` a seed may declare. */
export const PATTERN_MAX_SOURCE_LENGTH = 200

/**
 * Length cap of a value checked against a `pattern` that declares no `maxLength`. Public forms reach these
 * patterns anonymously, so the input of a backtracking regex has to be bounded.
 */
export const PATTERN_DEFAULT_MAX_LENGTH = 1000

/** Types that can carry `policies.unique`. A `relation` also has to be single. */
export const UNIQUE_BRANCH_TYPES: ReadonlySet<BranchType> = new Set<BranchType>(['text', 'number', 'date', 'relation'])

/** Types that can carry a `default`. */
export const DEFAULT_BRANCH_TYPES: ReadonlySet<BranchType> = new Set<BranchType>(['text', 'number', 'boolean', 'date', 'tags'])

/** Compiles a `textOptions.pattern` anchored to the whole value. Throws on an invalid expression. */
export function compileTextPattern(pattern: string): RegExp {
  // The bare source is compiled first: wrapping an unbalanced one such as `a)(b` could make it valid.
  new RegExp(pattern, 'u')
  return new RegExp(`^(?:${pattern})$`, 'u')
}

/** The constraint `value` breaks, as an `expected` token, or null. The empty string breaks none. */
export function textConstraintViolation(value: string, options: TextFieldOptions): string | null {
  if (value === '') return null
  const { pattern, minLength } = options
  const maxLength = options.maxLength ?? (pattern === undefined ? undefined : PATTERN_DEFAULT_MAX_LENGTH)
  // Characters, not UTF-16 units: an emoji counts once, as it does for SQLite's `length()`.
  const length = minLength === undefined && maxLength === undefined ? 0 : [...value].length
  if (minLength !== undefined && length < minLength) return `string(min:${minLength})`
  if (maxLength !== undefined && length > maxLength) return `string(max:${maxLength})`
  if (pattern !== undefined && !compileTextPattern(pattern).test(value)) return `string(pattern:${pattern})`
  return null
}

/**
 * Fills the fields a create payload does not name with their declared `default`. A key that is present is
 * never replaced, so an explicit `null` or `''` stays what the caller sent.
 */
export function withBranchDefaults(branches: readonly Branch[], payload: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...payload }
  for (const branch of branches) {
    if (branch.default === undefined) continue
    if (Object.hasOwn(payload, branch.alias) && payload[branch.alias] !== undefined) continue
    result[branch.alias] = Array.isArray(branch.default) ? [...branch.default] : branch.default
  }
  return result
}
