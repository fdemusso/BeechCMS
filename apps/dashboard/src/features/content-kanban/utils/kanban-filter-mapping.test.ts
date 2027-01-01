// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { ColumnFiltersState } from "@tanstack/react-table"
import { toActiveFilters } from "./kanban-filter-mapping"

describe("toActiveFilters", () => {
  it("returns an empty array when both inputs are undefined or empty", () => {
    const filters = toActiveFilters([], undefined)

    expect(filters).toEqual([])
  })

  it("maps ToolbarFilterGroup from columnFilters into FilterGroup with normalized conditions", () => {
    const columnFilters: ColumnFiltersState = [
      {
        id: "status",
        value: {
          columnId: "status",
          type: "select",
          conditions: [
            { id: "c1", op: "eq", value: "published" },
            { id: "c2", op: "eq", value: "" },
          ],
        },
      },
    ]

    const filters = toActiveFilters(columnFilters)

    expect(filters).toEqual([
      {
        column: "status",
        type: "select",
        conditions: [{ op: "eq", value: "published" }],
      },
    ])
  })

  it("maps boolean, number and is_empty conditions correctly", () => {
    const columnFilters: ColumnFiltersState = [
      {
        id: "featured",
        value: {
          columnId: "featured",
          type: "boolean",
          conditions: [{ id: "c1", op: "eq", value: true }],
        },
      },
      {
        id: "count",
        value: {
          columnId: "count",
          type: "number",
          conditions: [{ id: "c2", op: "gt", value: 10 }],
        },
      },
      {
        id: "archived",
        value: {
          columnId: "archived",
          type: "text",
          conditions: [{ id: "c3", op: "is_empty", value: null }],
        },
      },
    ]

    const filters = toActiveFilters(columnFilters)

    expect(filters).toEqual([
      {
        column: "featured",
        type: "boolean",
        conditions: [{ op: "eq", value: true }],
      },
      {
        column: "count",
        type: "number",
        conditions: [{ op: "gt", value: 10 }],
      },
      {
        column: "archived",
        type: "text",
        conditions: [{ op: "is_empty", value: null }],
      },
    ])
  })

  it("falls back to toolbarFilters when columnFilters is empty", () => {
    const toolbarFilters = {
      author: {
        columnId: "author",
        type: "text",
        conditions: [{ id: "c1", op: "contains", value: "Alice" }],
      },
    }

    const filters = toActiveFilters([], toolbarFilters)

    expect(filters).toEqual([
      {
        column: "author",
        type: "text",
        conditions: [{ op: "contains", value: "Alice" }],
      },
    ])
  })

  it("omits filter groups having zero effective conditions", () => {
    const columnFilters: ColumnFiltersState = [
      {
        id: "author",
        value: {
          columnId: "author",
          type: "text",
          conditions: [{ id: "c1", op: "contains", value: "   " }],
        },
      },
    ]

    const filters = toActiveFilters(columnFilters)

    expect(filters).toEqual([])
  })

  it.each<[string, string, unknown, unknown]>([
    ["text", "contains", "  beech ", "beech"],
    ["boolean", "eq", "true", true],
    ["boolean", "neq", "false", false],
    ["number", "eq", "7", 7],
    ["number", "gte", "2.5", 2.5],
    ["date", "lt", " 2026-01-01 ", "2026-01-01"],
    ["select", "in", ["a", "b"], ["a", "b"]],
    ["tags", "has_tag", "a", "a"],
    ["tags", "has_any_tag", ["a"], ["a"]],
    ["text", "starts_with", "be", "be"],
  ])("keeps a %s condition %s with its value in the engine's type", (type, op, value, expected) => {
    const filters = toActiveFilters([{ id: "f", value: { type, conditions: [{ op, value }] } }])

    expect(filters).toEqual([{ column: "f", type, conditions: [{ op, value: expected }] }])
  })

  it.each<[string, string, unknown]>([
    ["boolean", "eq", "yes"],
    ["number", "eq", "seven"],
    ["number", "gt", " "],
    ["text", "eq", null],
    ["date", "gt", 5],
    ["text", "contains", 5],
    ["select", "not_in", []],
    ["tags", "has_all_tags", []],
    ["tags", "has_tag", ""],
    ["text", "starts_with", undefined],
  ])("drops a %s condition %s whose value cannot be used", (type, op, value) => {
    const filters = toActiveFilters([{ id: "f", value: { type, conditions: [{ op, value }] } }])

    expect(filters).toEqual([])
  })

  it("reads a plain column filter value as an equality", () => {
    const filters = toActiveFilters([{ id: "status", value: "published" }])

    expect(filters).toEqual([{ column: "status", type: "text", conditions: [{ op: "eq", value: "published" }] }])
  })

  it("takes the column from the group, then from its key, and skips what is not a group", () => {
    const toolbarFilters = {
      ignored: "not a group",
      fallback: { conditions: [null, { value: "no operator" }, { op: "is_not_empty" }] },
      key: { column: "title", conditions: [{ op: "contains", value: "a" }] },
    }

    const filters = toActiveFilters(undefined, toolbarFilters)

    expect(filters).toEqual([
      { column: "fallback", type: "text", conditions: [{ op: "is_not_empty", value: null }] },
      { column: "title", type: "text", conditions: [{ op: "contains", value: "a" }] },
    ])
  })
})
