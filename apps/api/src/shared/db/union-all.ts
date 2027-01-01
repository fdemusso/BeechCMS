// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** SELECTs D1 accepts in one compound statement; the sixth fails with "too many terms in compound SELECT". */
const COMPOUND_SELECT_TERMS = 5

/**
 * Joins SELECTs with `UNION ALL`, however many there are: beyond D1's limit they are grouped into nested
 * subqueries. Every SELECT must return the same columns, and none may end with `ORDER BY` or `LIMIT`.
 */
export function unionAll(selects: readonly string[]): string {
  let terms = [...selects]
  while (terms.length > COMPOUND_SELECT_TERMS) {
    const groups: string[] = []
    for (let start = 0; start < terms.length; start += COMPOUND_SELECT_TERMS) {
      groups.push(`SELECT * FROM (${terms.slice(start, start + COMPOUND_SELECT_TERMS).join(' UNION ALL ')})`)
    }
    terms = groups
  }
  return terms.join(' UNION ALL ')
}
