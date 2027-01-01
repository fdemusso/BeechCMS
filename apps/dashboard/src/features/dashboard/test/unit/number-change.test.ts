// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { numberChange } from "@/features/dashboard/lib/number-change"

describe("numberChange", () => {
  it.each([
    ["up", 12, false, "good"],
    ["up", 12, true, "bad"],
    ["down", -12, false, "bad"],
    ["down", -12, true, "good"],
    ["flat", 0, true, "neutral"],
  ] as const)("reads a change that goes %s by %d, with lowerIsBetter %s, as %s", (trend, percentageChange, lowerIsBetter, tone) => {
    const change = numberChange({ percentageChange, trend }, lowerIsBetter)

    expect(change).toEqual({ percent: Math.abs(percentageChange), direction: trend, tone })
  })
})
