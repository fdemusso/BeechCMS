// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * @module Engine/Validation/ClearedColumns
 *
 * Check of an update against the fields `requiredOnCreate` keeps from being NULL (`generateWriteRules`).
 */

import type { Seed } from '../types.js'
import { isMultiRelation } from '../ddl/ddl.js'
import { serializeForDb } from '../query/serialize.js'
import type { ValidationDetail } from './index.js'

/**
 * Fields required on create that an update would store as NULL. Without this check the database refuses the write
 * and the caller gets a server error instead of a validation one.
 *
 * Judges `merged`, the values about to be stored: clearing the last translation of a localized field empties its
 * column too. An empty string is a value and is left to `requiredOnUpdate`. A field already NULL in `stored` is not
 * reported, the write did not empty it: the flag can be newer than the column. Pass `null` when `stored` is unknown.
 */
export function clearedRequiredColumnIssues(
  seed: Pick<Seed, 'branches'>,
  stored: Record<string, unknown> | null,
  merged: Record<string, unknown>,
): ValidationDetail[] {
  return seed.branches
    .filter((branch) => branch.requiredOnCreate && !isMultiRelation(branch) && Object.hasOwn(merged, branch.alias))
    .filter((branch) => merged[branch.alias] !== undefined && serializeForDb(branch, merged[branch.alias]) === null)
    .filter((branch) => stored === null || serializeForDb(branch, stored[branch.alias]) !== null)
    .map(({ alias }) => ({
      field: alias,
      expected: 'required-field',
      received: 'empty',
      message: `Field '${alias}' cannot be empty for update`,
    }))
}
