// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { legendEntriesThatFit } from "@/features/dashboard/lib/legend-fit"

describe("legendEntriesThatFit", () => {
  it.each([
    ["every entry when the row is wide enough", 100, 3],
    ["room for the button when some do not fit", 99, 2],
    ["no entry when only the button fits", 30, 0],
    ["every entry when the row is not measured yet", 0, 3],
  ])("returns %s", (_name, available, expected) => {
    expect(legendEntriesThatFit([30, 30, 30], 20, 5, available)).toBe(expected)
  })
})
