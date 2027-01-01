// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { statOptions, targetProgress } from "@/features/dashboard/lib/stat-options"

describe("statOptions", () => {
  it("fills in the defaults of an empty config", () => {
    expect(statOptions({ seedSlug: "posts" })).toMatchObject({
      formula: { op: "count" },
      window: "month",
      showChange: true,
      trendStyle: "line",
      lowerIsBetter: false,
    })
  })

  it("compares nothing over all time, but keeps the trend", () => {
    expect(statOptions({ window: "all", trendStyle: "bar" })).toMatchObject({ showChange: false, trendStyle: "bar" })
  })

  it("draws neither the change nor the trend when the trend is off", () => {
    expect(statOptions({ showTrend: false, trendStyle: "bar" })).toMatchObject({ showChange: false, trendStyle: "none" })
  })

  it("writes the prefix and the suffix around the number", () => {
    expect(statOptions({ prefix: "€", suffix: " net" }).write(12)).toBe("€12 net")
  })
})

describe("targetProgress", () => {
  it("measures the value against the goal", () => {
    expect(targetProgress(30, 120, String)).toEqual({ target: "120", progress: 25 })
  })

  it("is empty without a goal", () => {
    expect(targetProgress(30, undefined, String)).toEqual({})
  })
})
