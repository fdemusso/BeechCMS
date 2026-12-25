// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"

import { getOperatorOptions, operatorRequiresValue } from "@/components/filters/filter-operators"

describe("filter-operators", () => {
  it("gestisce operatori e require-value", () => {
    expect(operatorRequiresValue("eq")).toBe(true)
    expect(operatorRequiresValue("is_empty")).toBe(false)
    expect(operatorRequiresValue("is_not_empty")).toBe(false)

    const t = (key: string) => key
    expect(getOperatorOptions("number", t).map((o) => o.value)).toEqual([
      "gt",
      "lt",
      "gte",
      "lte",
      "eq",
      "is_not_empty",
      "is_empty",
    ])
    expect(getOperatorOptions("date", t)[0].value).toBe("gt")
    expect(getOperatorOptions("tags", t).map((o) => o.value)).toEqual([
      "contains",
      "is_not_empty",
      "is_empty",
    ])
    expect(getOperatorOptions("select", t).map((o) => o.value)).toEqual([
      "eq",
      "is_not_empty",
      "is_empty",
    ])
    expect(getOperatorOptions("text", t)[0].value).toBe("contains")
    expect(getOperatorOptions("system", t)[0].value).toBe("contains")
  })
})
