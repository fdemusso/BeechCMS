// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { sparklineBars, sparklinePaths, trendValues } from "@/features/dashboard/lib/sparkline"

const NOW = Date.parse("2026-03-31T15:00:00Z")

describe("trendValues", () => {
  it("counts a day with no entries as 0", () => {
    const points = [{ label: "2026-03-29", value: 2 }, { label: "2026-03-31", value: 5 }]

    expect(trendValues(points, "count", "all", NOW)).toEqual([2, 0, 5])
  })

  it("starts at the beginning of the period, before the first entry", () => {
    expect(trendValues([{ label: "2026-03-31", value: 4 }], "count", "week", NOW)).toEqual([0, 0, 0, 0, 0, 0, 4])
  })

  it("gathers a long period in at most twelve spans that end today", () => {
    const points = Array.from({ length: 30 }, (_, index) => ({ label: `2026-03-${String(index + 2).padStart(2, "0")}`, value: 1 }))

    const values = trendValues(points, "count", "month", NOW)

    expect(values).toEqual(Array.from({ length: 10 }, () => 3))
  })

  it("skips a day with no entries for an average, which has no value there", () => {
    const points = [{ label: "2026-03-29", value: 10 }, { label: "2026-03-31", value: 20 }]

    expect(trendValues(points, "avg", "all", NOW)).toEqual([10, 20])
  })

  it.each([
    ["no points", []],
    ["a single day", [{ label: "2026-03-31", value: 3 }]],
    ["only zeros", [{ label: "2026-03-30", value: 0 }, { label: "2026-03-31", value: 0 }]],
  ])("returns no values for %s", (_name, points) => {
    expect(trendValues(points, "count", "all", NOW)).toEqual([])
  })
})

describe("sparklinePaths", () => {
  it("draws the highest value at the top and the lowest at the bottom", () => {
    expect(sparklinePaths([0, 10, 5], 0).line).toBe("M0,97 L50,3 Q50,3 50,3 L100,50")
  })

  it("rounds a corner without reaching past the middle of its sides", () => {
    expect(sparklinePaths([0, 10, 0], 1000).line).toBe("M0,97 L25,50 Q50,3 75,50 L100,97")
  })

  it("draws equal values as a flat line in the middle", () => {
    expect(sparklinePaths([7, 7], 4).line).toBe("M0,50 L100,50")
  })
})

describe("sparklineBars", () => {
  it("measures each bar from zero, against the highest value", () => {
    expect(sparklineBars([10, 5, 0])).toEqual([100, 50, 0])
  })

  it("gives no height to a negative value", () => {
    expect(sparklineBars([-4, -2])).toEqual([0, 0])
  })
})
