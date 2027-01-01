// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { DistributionResult } from "@beechcms/core"

/** The design system has five series colours. A slice past them is grey, and so is the rest. */
const SLICE_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]
const REST_COLOR = "var(--muted-foreground)"

/** The corner of a slice, in px. The marks of the small trend chart use it too, so the two read as one family. */
export const MARK_RADIUS = 4

export const DEFAULT_SLICE_LIMIT = SLICE_COLORS.length

/** Not a value a field can hold by chance, so an entry whose value is "Other" keeps its own slice. */
const REST_KEY = "\u0000rest"

export interface DonutSlice {
  key: string
  label: string
  value: number
  color: string
  hidden: boolean
  /** Share of the slices on screen, 0 to 100. A hidden slice has none. */
  percent: number
}

/** Whole percentages that add up to 100: the largest remainders take the missing points. A share under 1 is kept as it is. */
function roundShares(shares: number[]): number[] {
  const rounded = shares.map(Math.floor)
  const missing = Math.round(shares.reduce((sum, share) => sum + share, 0)) - rounded.reduce((sum, share) => sum + share, 0)
  shares
    .map((share, index) => ({ index, remainder: share - Math.floor(share) }))
    .sort((a, b) => b.remainder - a.remainder)
    .slice(0, missing)
    .forEach(({ index }) => { rounded[index] += 1 })
  return rounded.map((share, index) => (shares[index] < 1 ? shares[index] : share))
}

/** The slices of the ring, largest first, with everything past the limit in one last slice. */
export function buildDonutSlices(
  { slices, total }: DistributionResult,
  restLabel: string,
  hiddenKeys: ReadonlySet<string>,
): DonutSlice[] {
  const named = slices.map((slice, index) => ({
    key: slice.label,
    label: slice.label,
    value: slice.value,
    color: SLICE_COLORS[index] ?? REST_COLOR,
  }))
  const rest = total - named.reduce((sum, slice) => sum + slice.value, 0)
  const all = rest > 0 ? [...named, { key: REST_KEY, label: restLabel, value: rest, color: REST_COLOR }] : named

  const shown = all.map((slice) => (hiddenKeys.has(slice.key) ? 0 : slice.value))
  const shownTotal = sumOf(shown)
  const percents = roundShares(shown.map((value) => (shownTotal > 0 ? (value / shownTotal) * 100 : 0)))

  return all.map((slice, index) => ({ ...slice, hidden: hiddenKeys.has(slice.key), percent: percents[index] }))
}

function sumOf(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0)
}

export function visibleTotal(slices: readonly DonutSlice[]): number {
  return sumOf(slices.map((slice) => (slice.hidden ? 0 : slice.value)))
}

/** The hidden slices after a click on one in the legend. The last slice on screen stays. */
export function toggleSlice(slices: readonly DonutSlice[], key: string): Set<string> {
  const hidden = new Set(slices.filter((slice) => slice.hidden).map((slice) => slice.key))
  if (hidden.delete(key)) return hidden
  if (slices.length - hidden.size > 1) hidden.add(key)
  return hidden
}
