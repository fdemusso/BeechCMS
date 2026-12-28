// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { generateUniqueDuplicateCount, hasBlindIndex, isUniqueBranch, type ISchemaMutator, type Seed } from '@beechcms/core'

/**
 * Aliases of fields about to become unique whose stored values already collide: their index could not be
 * built. A column that does not exist yet holds nothing, and an index already in place cannot be violated.
 */
export async function findUniqueViolations(
  schemaMutator: ISchemaMutator,
  candidate: Seed,
  existingColumns: ReadonlySet<string> | null,
  previous: Seed | null | undefined,
): Promise<string[]> {
  if (existingColumns === null) return []
  const alreadyUnique = new Set(previous?.branches.filter(isUniqueBranch).map(b => b.alias))
  const violations: string[] = []
  for (const branch of candidate.branches) {
    if (!isUniqueBranch(branch) || alreadyUnique.has(branch.alias)) continue
    const column = hasBlindIndex(branch) ? `${branch.alias}_bidx` : branch.alias
    if (!existingColumns.has(column)) continue
    const duplicates = await schemaMutator.sumCounts([generateUniqueDuplicateCount(candidate, branch)])
    if (duplicates > 0) violations.push(branch.alias)
  }
  return violations
}

export function uniqueViolationMessage(alias: string): string {
  return `Field '${alias}' cannot be unique: active entries already share a value. Change them first.`
}

/** Problem body for a schema change that would make `aliases` unique over colliding values. */
export function uniqueViolationProblem(aliases: string[]) {
  return {
    type: 'unique-violates-existing-data',
    title: 'Unique constraint violated by existing data',
    status: 422 as const,
    detail: aliases.map(uniqueViolationMessage).join(' '),
    errors: aliases.map(field => ({ field, expected: 'unique', received: 'duplicate', message: uniqueViolationMessage(field) })),
  }
}
