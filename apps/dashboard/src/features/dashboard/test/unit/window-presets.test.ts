// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { WidgetWindow } from "@beechcms/widget-sdk"
import { pickedRange, resolvePreset, WINDOW_PRESETS } from "@/features/dashboard/lib/window-presets"

// Local time, like the ranges: the viewer's own days are what the presets cover.
const NOW = new Date(2026, 2, 15, 10, 30)

const seconds = (date: Date) => Math.floor(date.getTime() / 1000)

describe("pickedRange", () => {
  it("covers both days in full", () => {
    const range = pickedRange(new Date(2026, 2, 3, 9), new Date(2026, 2, 5, 9))

    expect(range).toEqual({
      from: seconds(new Date(2026, 2, 3, 0, 0, 0)),
      to: seconds(new Date(2026, 2, 5, 23, 59, 59)),
    })
  })

  it("turns a single day into a range of that day", () => {
    const range = pickedRange(new Date(2026, 2, 3, 9))

    expect(range).toEqual({
      from: seconds(new Date(2026, 2, 3, 0, 0, 0)),
      to: seconds(new Date(2026, 2, 3, 23, 59, 59)),
    })
  })
})

describe("resolvePreset", () => {
  it.each(WINDOW_PRESETS.map((preset) => preset.key))("recognises the window the %s preset stores", (key) => {
    const stored = WINDOW_PRESETS.find((preset) => preset.key === key)?.toWindow(NOW) ?? "all"

    const preset = resolvePreset(stored, NOW)

    expect(preset).toBe(key)
  })

  it("recognises last month across the start of a year", () => {
    const december = pickedRange(new Date(2025, 11, 1), new Date(2025, 11, 31))

    const preset = resolvePreset(december, new Date(2026, 0, 10))

    expect(preset).toBe("lastMonth")
  })

  it("reads as custom a this-month range stored on an earlier day", () => {
    const stored: WidgetWindow = pickedRange(new Date(2026, 2, 1), new Date(2026, 2, 14))

    const preset = resolvePreset(stored, NOW)

    expect(preset).toBe("custom")
  })
})
