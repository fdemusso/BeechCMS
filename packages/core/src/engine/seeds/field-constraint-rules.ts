// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Branch, Seed } from '../types.js'
import { isLocalizedBranch } from '../localization/localization.js'
import { resolveClassification } from '../privacy/policies.js'
import { schemaForBranch } from '../validation/schema-builders.js'
import {
  compileTextPattern,
  DEFAULT_BRANCH_TYPES,
  PATTERN_MAX_SOURCE_LENGTH,
  UNIQUE_BRANCH_TYPES,
} from '../validation/field-constraints.js'
import { isCompositeBranch } from '../validation/composite-branch.js'

function textOptionIssues(branch: Branch, path: string): string[] {
  const options = branch.textOptions
  if (options === undefined) return []
  if (branch.type !== 'text') return [`branch '${path}': textOptions is valid only on type 'text'`]
  if (typeof options !== 'object' || options === null) return [`branch '${path}': textOptions must be an object`]

  const issues: string[] = []
  const { pattern, minLength, maxLength } = options
  for (const [key, value] of [['minLength', minLength], ['maxLength', maxLength]] as const) {
    if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
      issues.push(`branch '${path}': textOptions.${key} must be a non-negative integer`)
    }
  }
  if (typeof minLength === 'number' && typeof maxLength === 'number' && minLength > maxLength) {
    issues.push(`branch '${path}': textOptions.minLength must be <= maxLength`)
  }
  if (pattern !== undefined) {
    if (typeof pattern !== 'string' || pattern.length === 0 || pattern.length > PATTERN_MAX_SOURCE_LENGTH) {
      issues.push(`branch '${path}': textOptions.pattern must be a string of 1 to ${PATTERN_MAX_SOURCE_LENGTH} characters`)
    } else {
      try {
        compileTextPattern(pattern)
      } catch {
        issues.push(`branch '${path}': textOptions.pattern is not a valid regular expression (the 'u' flag applies)`)
      }
    }
  }
  return issues
}

function uniqueIssues(branch: Branch): string[] {
  const unique: unknown = branch.policies?.unique
  if (unique === undefined || unique === false) return []
  const path = branch.alias
  if (unique !== true) return [`branch '${path}': policies.unique must be a boolean`]
  if (!UNIQUE_BRANCH_TYPES.has(branch.type) || (branch.type === 'relation' && branch.multiple === true)) {
    return [`branch '${path}': policies.unique is valid on text, number, date and single relation fields`]
  }
  if (isLocalizedBranch(branch)) return [`branch '${path}': a localized field cannot be unique`]
  // Ciphertext differs on every write, so only the blind index can tell two equal values apart.
  if (resolveClassification(branch).storage === 'encrypt' && branch.policies?.filter === false) {
    return [`branch '${path}': a unique encrypted field needs its blind index, so policies.filter cannot be false`]
  }
  return []
}

function defaultIssues(branch: Branch): string[] {
  if (branch.default === undefined) return []
  const path = branch.alias
  if (!DEFAULT_BRANCH_TYPES.has(branch.type)) {
    return [`branch '${path}': default is valid on text, number, boolean, date and tags fields`]
  }
  if (branch.policies?.unique === true) {
    return [`branch '${path}': a unique field cannot have a default, the second entry would collide`]
  }
  // An option list that is itself invalid is reported by the tags rule; a schema cannot be built from it.
  if (branch.options !== undefined && !Array.isArray(branch.options)) return []
  const schema = schemaForBranch(
    { ...branch, localized: false },
    {
      allowNull: false,
      operation: 'create',
      requireAtLeastOneValidField: false,
      enforceRequiredFields: false,
      maxTextLength: 50_000,
      idGenerator: undefined,
      localeConfig: undefined,
    },
  )
  const parsed = schema.safeParse(branch.default)
  const isEmpty = branch.default === '' || parsed.data === undefined
  if (!parsed.success || isEmpty) return [`branch '${path}': default is not a valid value for this field`]
  return []
}

/** Fatal messages about `policies.unique`, `default` and `textOptions` of one seed. */
export function fieldConstraintIssues(seed: Seed): string[] {
  return seed.branches.flatMap((branch) => {
    const issues = [...uniqueIssues(branch), ...defaultIssues(branch), ...textOptionIssues(branch, branch.alias)]
    if (!isCompositeBranch(branch)) return issues
    for (const sub of branch.fields ?? []) {
      const path = `${branch.alias}.${sub.alias}`
      if (sub.policies?.unique) issues.push(`branch '${path}': a sub-field cannot be unique`)
      if (sub.default !== undefined) issues.push(`branch '${path}': a sub-field cannot have a default`)
      issues.push(...textOptionIssues(sub, path))
    }
    return issues
  })
}
