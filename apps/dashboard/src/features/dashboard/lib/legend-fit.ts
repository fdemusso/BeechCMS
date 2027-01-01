// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * How many legend entries fit on one row. When some do not, the row also holds the "+N more" button. An unmeasured
 * row (`available` of 0) shows every entry.
 */
export function legendEntriesThatFit(widths: readonly number[], moreWidth: number, gap: number, available: number): number {
  if (available <= 0) return widths.length
  const total = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(widths.length - 1, 0)
  if (total <= available) return widths.length

  let used = moreWidth
  let count = 0
  for (const width of widths) {
    used += width + gap
    if (used > available) break
    count += 1
  }
  return count
}
