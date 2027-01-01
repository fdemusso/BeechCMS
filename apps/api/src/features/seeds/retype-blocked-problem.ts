// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { resolveClassification, type Branch, type BranchType, type RetypeBlockers } from '@beechcms/core'

const EXPECTED: Partial<Record<BranchType, string>> = {
  number: 'a number of at most 17 significant digits',
  boolean: 'true, false, 1 or 0',
  date: 'an ISO 8601 date in a text, or whole Unix seconds in a number, between the years 0000 and 9999',
  json: 'a JSON object or array',
  tags: 'a JSON array of distinct tags, or one tag',
  file: 'an http or https URL',
}

function expectedValue(branch: Branch, newType: BranchType): string {
  if (branch.type !== 'relation' && resolveClassification(branch).storage !== 'plain') {
    return 'an empty field: protected values cannot be checked or converted'
  }
  if ((newType === 'boolean' && branch.type === 'date') || (newType === 'date' && branch.type === 'boolean')) {
    return `an empty field: a ${branch.type} has no equivalent`
  }
  return EXPECTED[newType] ?? 'a value the new type can hold'
}

/**
 * Problem body for a retype that stored values stop. It names entries by id, never by value or slug: managing
 * content types does not imply reading content.
 */
export function retypeBlockedProblem(branch: Branch, newType: BranchType, blockers: RetypeBlockers[]) {
  const errors = blockers.map(({ reason, table, ids, total }) => {
    const where = table === 'drafts' ? 'pending draft(s)' : total === 1 ? 'entry' : 'entries'
    const shown = `${ids.join(', ')}${total > ids.length ? `, and ${total - ids.length} more` : ''}`
    const expected = reason === 'duplicate' ? 'unique' : expectedValue(branch, newType)
    const problem = reason === 'duplicate'
      ? `would hold the same value as another entry in the unique field '${branch.alias}'`
      : `cannot be converted to '${newType}' without changing the value of '${branch.alias}' (expected ${expected})`
    return {
      field: branch.alias,
      expected,
      received: reason === 'duplicate' ? 'duplicate' : 'incompatible',
      message: `${total} ${where} ${problem}: ${shown}.`,
    }
  })
  return {
    type: 'retype-data-incompatible',
    title: 'Retype would change stored data',
    status: 422 as const,
    detail: `${errors.map(error => error.message).join(' ')} Nothing was changed. Fix or clear these values first.`,
    errors,
  }
}
