// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { relationEntryLabel } from "./use-relation-search"

const labelOf = (data: Record<string, unknown>, alias: string) => data[alias]

describe("relationEntryLabel", () => {
  it.each([
    ["the display field", { id: "1", slug: "oak", data: { name: "Oak" } }, "Oak"],
    ["a number as text", { id: "1", slug: "oak", data: { name: 0 } }, "0"],
    ["the slug when the field is blank", { id: "1", slug: "oak", data: { name: "" } }, "oak"],
    ["the id when there is no slug", { id: "1", slug: null, data: {} }, "1"],
  ])("is %s", (_case, entry, expected) => {
    const label = relationEntryLabel(entry, labelOf as never, "name")

    expect(label).toBe(expected)
  })
})
