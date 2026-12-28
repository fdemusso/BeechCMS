// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { resolveClassification, resolvePolicies, type Branch, type FilterGroup, type Seed } from '@beechcms/core'

/** True when an authenticated response never carries the field's value in clear. */
export function isConcealedBranch(branch: Branch): boolean {
  return resolvePolicies(branch).visibility !== 'full' || resolveClassification(branch).authVisibility === 'hidden'
}

/**
 * Aliases of the filtered fields that are concealed and not explicitly filterable (`policies.filter: true`).
 * A match count reveals a value the response conceals.
 */
export function findForbiddenFilters(seed: Seed, filters: readonly FilterGroup[]): string[] {
  const filtered = new Set(filters.map((group) => group.column))
  return seed.branches
    .filter((branch) => filtered.has(branch.alias) && isConcealedBranch(branch) && !resolvePolicies(branch).filter)
    .map((branch) => branch.alias)
}

/** Same rule for the sort column: the row order reveals the concealed values. */
export function isSortForbidden(seed: Seed, column: string): boolean {
  const branch = seed.branches.find((candidate) => candidate.alias === column)
  return branch !== undefined && isConcealedBranch(branch) && !resolvePolicies(branch).sort
}

/**
 * Whether a field's value may be copied outside its row: stored in clear and shown by reads as it is. A copy is
 * read without the field's policy and is not sealed, so a protected value stays out of it.
 */
export function isQuotableBranch(branch: Branch): boolean {
  if (isConcealedBranch(branch)) return false
  // A relation column holds a foreign key: nothing is ever sealed in it.
  return branch.type === 'relation' || resolveClassification(branch).storage === 'plain'
}

/** The `title` and `name` of an entry that may be quoted in a notification or the activity log. */
export function visibleLabels(seed: Seed, data: Record<string, unknown>): { title?: unknown; name?: unknown } {
  const quotable = (alias: string): unknown => {
    const branch = seed.branches.find((candidate) => candidate.alias === alias)
    return Object.hasOwn(data, alias) && !(branch && !isQuotableBranch(branch)) ? data[alias] : undefined
  }
  return { title: quotable('title'), name: quotable('name') }
}
