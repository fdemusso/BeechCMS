// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { defineSeed, type WidgetFilter } from "@beechcms/core"
import { filterValueInput, withOperator } from "@/features/dashboard/lib/widget-filter-edit"

// Rule 3.5 exception: the cases need a tags field with options and one without.
const seed = defineSeed({
  slug: "stock",
  label: "Stock",
  labelPlural: "Stock",
  displayNameAlias: "name",
  branches: [
    { id: "br_01", alias: "name", label: "Name", type: "text" },
    { id: "br_02", alias: "labels", label: "Labels", type: "tags", options: [{ value: "new", color: "#2F6F4E" }, { value: "sale", color: "#B4541A" }] },
    { id: "br_03", alias: "keywords", label: "Keywords", type: "tags" },
  ],
})

describe("filterValueInput", () => {
  it("offers the entry statuses for the status column", () => {
    const input = filterValueInput(seed, "status", "text")

    expect(input).toEqual({ type: "select", selectOptions: ["draft", "published", "archived"] })
  })

  it("offers the options of a tags field", () => {
    const input = filterValueInput(seed, "labels", "tags")

    expect(input).toEqual({ type: "tags", availableTags: ["new", "sale"] })
  })

  it("falls back to free text for tags without options", () => {
    const input = filterValueInput(seed, "keywords", "tags")

    expect(input).toEqual({ type: "text" })
  })

  it.each(["day", "instant"] as const)("asks for a date when the column holds a %s", (kind) => {
    const input = filterValueInput(seed, "created_at", kind)

    expect(input).toEqual({ type: "date" })
  })
})

describe("withOperator", () => {
  it("keeps the value the new operator still needs", () => {
    const filter: WidgetFilter = { column: "name", op: "eq", compare: { kind: "value", value: "Oak" } }

    const next = withOperator(filter, "contains")

    expect(next).toEqual({ column: "name", op: "contains", compare: { kind: "value", value: "Oak" } })
  })

  it("drops the value for an operator that takes none", () => {
    const filter: WidgetFilter = { column: "name", op: "eq", compare: { kind: "value", value: "Oak" } }

    const next = withOperator(filter, "is_empty")

    expect(next).toEqual({ column: "name", op: "is_empty" })
  })

  it("drops a comparison with another field, which contains does not support", () => {
    const filter: WidgetFilter = { column: "name", op: "eq", compare: { kind: "field", column: "keywords" } }

    const next = withOperator(filter, "contains")

    expect(next).toEqual({ column: "name", op: "contains" })
  })
})
