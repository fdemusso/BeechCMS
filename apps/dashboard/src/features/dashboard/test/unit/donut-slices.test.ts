// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { buildDonutSlices, toggleSlice, visibleTotal } from "@/features/dashboard/lib/donut-slices"

const NONE = new Set<string>()
const slicesOf = (...values: number[]) => values.map((value, index) => ({ label: `value-${index}`, value }))

describe("buildDonutSlices", () => {
  it("gathers what is past the limit in one last grey slice", () => {
    const slices = buildDonutSlices({ slices: slicesOf(50, 30), total: 100 }, "Other", NONE)

    expect(slices.map(({ label, value }) => [label, value])).toEqual([["value-0", 50], ["value-1", 30], ["Other", 20]])
    expect(slices[2].color).toBe("var(--muted-foreground)")
  })

  it("adds no last slice when every value is listed", () => {
    const slices = buildDonutSlices({ slices: slicesOf(3, 1), total: 4 }, "Other", NONE)

    expect(slices).toHaveLength(2)
  })

  it("rounds the shares so that they add up to 100", () => {
    const slices = buildDonutSlices({ slices: slicesOf(1, 1, 1), total: 3 }, "Other", NONE)

    expect(slices.map((slice) => slice.percent)).toEqual([34, 33, 33])
  })

  it("keeps a share under 1 instead of rounding it to 0", () => {
    const slices = buildDonutSlices({ slices: slicesOf(995, 5), total: 1000 }, "Other", NONE)

    expect(slices[1].percent).toBeCloseTo(0.5)
  })

  it("shares the ring among the slices on screen when one is hidden", () => {
    const slices = buildDonutSlices({ slices: slicesOf(50, 30, 20), total: 100 }, "Other", new Set(["value-0"]))

    expect(slices.map((slice) => slice.percent)).toEqual([0, 60, 40])
    expect(visibleTotal(slices)).toBe(50)
  })

  it("keeps a stored value with the same name as the last slice apart from it", () => {
    const slices = buildDonutSlices({ slices: [{ label: "Other", value: 6 }], total: 10 }, "Other", NONE)

    expect(new Set(slices.map((slice) => slice.key)).size).toBe(2)
  })
})

describe("toggleSlice", () => {
  it("hides a slice and shows it again", () => {
    const data = { slices: slicesOf(2, 1), total: 3 }

    const hidden = toggleSlice(buildDonutSlices(data, "Other", NONE), "value-0")
    const shown = toggleSlice(buildDonutSlices(data, "Other", hidden), "value-0")

    expect([...hidden]).toEqual(["value-0"])
    expect([...shown]).toEqual([])
  })

  it("leaves the last slice on screen", () => {
    const slices = buildDonutSlices({ slices: slicesOf(2, 1), total: 3 }, "Other", new Set(["value-0"]))

    expect([...toggleSlice(slices, "value-1")]).toEqual(["value-0"])
  })
})
