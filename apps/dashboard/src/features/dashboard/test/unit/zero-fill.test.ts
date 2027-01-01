// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { zeroFillDaily } from "@/features/dashboard/lib/zero-fill"

describe("zeroFillDaily", () => {
  it("adds a zero for each day without a point, across the end of a month", () => {
    const filled = zeroFillDaily([{ label: "2026-02-27", value: 4 }, { label: "2026-03-02", value: 1 }])

    expect(filled).toEqual([
      { label: "2026-02-27", value: 4 },
      { label: "2026-02-28", value: 0 },
      { label: "2026-03-01", value: 0 },
      { label: "2026-03-02", value: 1 },
    ])
  })

  it("leaves a single point as it is", () => {
    const filled = zeroFillDaily([{ label: "2026-02-27", value: 4 }])

    expect(filled).toEqual([{ label: "2026-02-27", value: 4 }])
  })
})
