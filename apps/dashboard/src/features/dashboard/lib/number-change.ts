// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

export interface NumberChange {
  /** Absolute percentage: the direction carries the sign. */
  percent: number
  direction: "up" | "down" | "flat"
  /** Whether the change is good news, which a decrease can be. */
  tone: "good" | "bad" | "neutral"
}

export function numberChange(
  growth: { percentageChange: number; trend: NumberChange["direction"] },
  lowerIsBetter: boolean,
): NumberChange {
  const { percentageChange, trend: direction } = growth
  const percent = Math.abs(percentageChange)
  if (direction === "flat") return { percent, direction, tone: "neutral" }
  const isGood = (direction === "down") === lowerIsBetter
  return { percent, direction, tone: isGood ? "good" : "bad" }
}
