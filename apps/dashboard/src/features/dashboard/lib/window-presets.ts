// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isDateRange, type DateRange, type WidgetWindow } from "@beechcms/widget-sdk"

type WindowPreset = "all" | "week" | "month" | "year" | "thisMonth" | "lastMonth" | "thisYear" | "custom"

/** Two ranges this close, in seconds, are the same preset: the clock may have moved on since one was stored. */
const SAME_RANGE_SECONDS = 60

/** From the start of the first day to the last second of the last one, in the viewer's timezone. */
export function pickedRange(from: Date, to: Date = from): DateRange {
  const start = new Date(from)
  start.setHours(0, 0, 0, 0)
  const end = new Date(to)
  end.setHours(23, 59, 59, 999)
  return { from: Math.floor(start.getTime() / 1000), to: Math.floor(end.getTime() / 1000) }
}

function thisMonthRange(now: Date): DateRange {
  return pickedRange(new Date(now.getFullYear(), now.getMonth(), 1), now)
}

function lastMonthRange(now: Date): DateRange {
  return pickedRange(new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0))
}

function thisYearRange(now: Date): DateRange {
  return pickedRange(new Date(now.getFullYear(), 0, 1), now)
}

interface WindowPresetOption {
  readonly key: WindowPreset
  readonly toWindow: (now: Date) => WidgetWindow
}

/** The presets the popover offers, in order. */
export const WINDOW_PRESETS: readonly WindowPresetOption[] = [
  { key: "all", toWindow: () => "all" },
  { key: "week", toWindow: () => "week" },
  { key: "thisMonth", toWindow: thisMonthRange },
  { key: "thisYear", toWindow: thisYearRange },
]

/** The preset a stored window stands for, or "custom" for a range that matches none. */
export function resolvePreset(value: WidgetWindow, now: Date): WindowPreset {
  if (!isDateRange(value)) return value
  const candidates: [WindowPreset, DateRange][] = [
    ["thisMonth", thisMonthRange(now)],
    ["lastMonth", lastMonthRange(now)],
    ["thisYear", thisYearRange(now)],
  ]
  const match = candidates.find(
    ([, range]) =>
      Math.abs(range.from - value.from) < SAME_RANGE_SECONDS && Math.abs(range.to - value.to) < SAME_RANGE_SECONDS,
  )
  return match?.[0] ?? "custom"
}
