// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { AggregateFormula, TimeseriesPoint, TimeWindow } from "@beechcms/core"

const DAY_MS = 86_400_000
/** More points than this and the line turns to noise at the width of a card. */
const MAX_POINTS = 12
const WINDOW_DAYS: Record<Exclude<TimeWindow, "all">, number> = { week: 7, month: 30, year: 365 }

/** A day with no entries is worth 0 for these, and has no value for the others (an average, a minimum…). */
const ADDITIVE: ReadonlySet<AggregateFormula["op"]> = new Set(["count", "sum", "countWhere"])

const dayOf = (label: string) => Math.floor(Date.parse(`${label}T00:00:00Z`) / DAY_MS)

function combine(values: number[], op: AggregateFormula["op"]): number {
  if (op === "min") return Math.min(...values)
  if (op === "max") return Math.max(...values)
  const sum = values.reduce((total, value) => total + value, 0)
  return ADDITIVE.has(op) ? sum : sum / values.length
}

/**
 * The values of the small trend line: the daily points of the period gathered in up to twelve equal spans that end
 * today. Empty when there is no trend to show.
 */
export function trendValues(
  points: readonly TimeseriesPoint[],
  op: AggregateFormula["op"],
  window: TimeWindow,
  now = Date.now(),
): number[] {
  const days = points.map(({ label, value }) => ({ day: dayOf(label), value })).filter(({ day }) => Number.isFinite(day))
  if (days.length === 0) return []

  const today = Math.floor(now / DAY_MS)
  const length = window === "all" ? today - days[0].day + 1 : WINDOW_DAYS[window]
  const span = Math.max(1, Math.ceil(length / MAX_POINTS))
  // Spans are counted back from today. An incomplete oldest one would start the line with a false low.
  const spans = Math.floor(length / span)

  const grouped = Array.from({ length: spans }, (): number[] => [])
  for (const { day, value } of days) {
    const index = spans - 1 - Math.floor((today - day) / span)
    grouped[index]?.push(value)
  }

  const isAdditive = ADDITIVE.has(op)
  const values = grouped.filter((group) => isAdditive || group.length > 0).map((group) => combine(group, op))
  return values.length > 1 && values.some((value) => value !== 0) ? values : []
}

export interface SparklinePaths {
  line: string
  area: string
}

/** Kept clear above and below, so the stroke is not cut at the highest and lowest points. */
const INSET = 3

/** The usual size in px of the box once stretched, to round the corners of the line by a length on screen. */
const DRAWN = { width: 240, height: 48 }

interface Point {
  x: number
  y: number
}

const round = (value: number) => Math.round(value * 100) / 100
const write = ({ x, y }: Point) => `${round(x)},${round(y)}`

/** The point `length` px from `from` towards `to`, at most half way, so two corners never overlap. */
function towards(from: Point, to: Point, length: number): Point {
  const distance = Math.hypot(((to.x - from.x) * DRAWN.width) / 100, ((to.y - from.y) * DRAWN.height) / 100)
  const share = Math.min(0.5, length / distance)
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share }
}

/**
 * The line and the area under it, in a 100 by 100 box that the card stretches, with its corners rounded by about
 * `radius` px. Equal values draw a flat line in the middle.
 */
export function sparklinePaths(values: readonly number[], radius: number): SparklinePaths {
  const min = Math.min(...values)
  const range = Math.max(...values) - min
  const points = values.map((value, index) => ({
    x: (index / (values.length - 1)) * 100,
    y: range === 0 ? 50 : 100 - INSET - ((value - min) / range) * (100 - 2 * INSET),
  }))

  // A quadratic curve that starts this far from a right-angled corner bends, at its tightest, with the radius asked for.
  const reach = radius * Math.SQRT2
  const line = points
    .map((point, index) => {
      if (index === 0) return `M${write(point)}`
      if (index === points.length - 1) return `L${write(point)}`
      return `L${write(towards(point, points[index - 1], reach))} Q${write(point)} ${write(towards(point, points[index + 1], reach))}`
    })
    .join(" ")
  return { line, area: `${line} L100,100 L0,100 Z` }
}

/** The height of one bar per value, in percent of the box, from zero: a value of zero or less has no height. */
export function sparklineBars(values: readonly number[]): number[] {
  const max = Math.max(...values)
  return values.map((value) => (max > 0 ? Math.max(0, value / max) * 100 : 0))
}
