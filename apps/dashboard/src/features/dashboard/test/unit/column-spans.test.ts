// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { DashboardSection } from "@beechcms/core"
import { resolveColumnSpans } from "@/features/dashboard/lib/column-spans"

function section(columnCount: number, columnSpans?: number[]): DashboardSection {
  const columns = Array.from({ length: columnCount }, (_, index) => ({ id: `col-${index}`, widgets: [] }))
  return { id: "section-1", columns, ...(columnSpans ? { columnSpans } : {}) }
}

describe("resolveColumnSpans", () => {
  it("uses the spans of the section when there is one for each column", () => {
    const spans = resolveColumnSpans(section(2, [8, 4]))

    expect(spans).toEqual([8, 4])
  })

  it("splits the row equally when the spans do not match the columns", () => {
    const spans = resolveColumnSpans(section(3, [8, 4]))

    expect(spans).toEqual([4, 4, 4])
  })

  it("gives the units left over to the first columns", () => {
    const spans = resolveColumnSpans(section(5))

    expect(spans).toEqual([3, 3, 2, 2, 2])
  })
})
