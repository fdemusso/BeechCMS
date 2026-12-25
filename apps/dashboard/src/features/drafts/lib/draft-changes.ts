// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isLocalizedBranch, resolvePolicies, type Branch, type Seed } from "@beechcms/core"

export interface DraftChange {
  /** Unique per field and language. */
  key: string
  branch: Branch
  /** Set for a localized field: each language that differs is its own change. */
  locale?: string
  current: unknown
  draft: unknown
}

const isBlank = (value: unknown) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Deep equality that ignores object key order and treats every empty form alike. */
function isSame(a: unknown, b: unknown): boolean {
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b)
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => isSame(item, b[index]))
  }
  if (isRecord(a) && isRecord(b)) {
    return Object.keys({ ...a, ...b }).every((key) => isSame(a[key], b[key]))
  }
  return a === b
}

/**
 * The fields publishing the draft would change, in the seed's order. A draft row holds only the
 * fields it touched, so a field absent from `draft` is unchanged, not emptied.
 */
export function draftChanges(
  seed: Seed,
  current: Record<string, unknown>,
  draft: Record<string, unknown>,
): DraftChange[] {
  return seed.branches.flatMap((branch): DraftChange[] => {
    if (!Object.hasOwn(draft, branch.alias) || resolvePolicies(branch).visibility === "hidden") return []
    const before = current[branch.alias]
    const after = draft[branch.alias]

    if (isLocalizedBranch(branch) && (isRecord(before) || isRecord(after))) {
      const beforeByLocale = isRecord(before) ? before : {}
      const afterByLocale = isRecord(after) ? after : {}
      return Object.keys({ ...beforeByLocale, ...afterByLocale })
        .filter((locale) => !isSame(beforeByLocale[locale], afterByLocale[locale]))
        .map((locale) => ({
          key: `${branch.alias}.${locale}`,
          branch,
          locale,
          current: beforeByLocale[locale],
          draft: afterByLocale[locale],
        }))
    }

    return isSame(before, after) ? [] : [{ key: branch.alias, branch, current: before, draft: after }]
  })
}
