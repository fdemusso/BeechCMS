// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { StatWidgetConfig, TimeWindow, WidgetFormula } from "@beechcms/core"
import { formatDecimal } from "@/lib/locale"

export interface StatOptions {
  formula: WidgetFormula
  window: TimeWindow
  /** False for "all time", which has no earlier period to compare with. */
  showChange: boolean
  trendStyle: "line" | "bar" | "none"
  lowerIsBetter: boolean
  /** The number written for reading, with its prefix and suffix. */
  write: (value: number) => string
}

/** The options of a statistic with every default filled in. */
export function statOptions(config: StatWidgetConfig): StatOptions {
  const { formula = { op: "count" }, window = "month", showTrend = true, trendStyle = "line", lowerIsBetter = false, prefix = "", suffix = "" } = config
  return {
    formula,
    window,
    showChange: showTrend && window !== "all",
    trendStyle: showTrend ? trendStyle : "none",
    lowerIsBetter,
    write: (value) => `${prefix}${formatDecimal(value)}${suffix}`,
  }
}

/** The goal and how much of it is reached. Nothing without a goal. */
export function targetProgress(value: number, target: number | undefined, write: StatOptions["write"]) {
  return target === undefined ? {} : { target: write(target), progress: (value / target) * 100 }
}
