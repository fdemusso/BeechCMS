// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { DraftSummary } from "@/features/drafts"
import type { ToolbarFilterGroup } from "@/lib/filter-dsl"
import { selectDraftRows } from "./draft-rows"

function draft(title: string, patch: Partial<DraftSummary> = {}): DraftSummary {
  return {
    id: "550e8400-e29b-41d4-a716-446655440000",
    seedSlug: "posts",
    seedLabel: "Post",
    title,
    updatedAt: Date.UTC(2026, 0, 15, 12) / 1000,
    lastModifiedBy: { name: "Ada", email: "ada@beech.local" },
    hasPendingChanges: false,
    ...patch,
  }
}

function contains(columnId: string, value: string): ToolbarFilterGroup {
  return { columnId, label: columnId, type: "text", conditions: [{ id: `c-${columnId}`, op: "contains", value }] }
}

const ALL = { search: "", filters: {}, sorting: [] }
const titles = (rows: DraftSummary[]) => rows.map((row) => row.title)

describe("selectDraftRows", () => {
  it.each([
    ["the title", "blue"],
    ["the content type", "product"],
    ["the author's name", "grace"],
    ["the author's email", "navy.mil"],
  ])("searches in %s, whatever the case and the spaces around", (_field, search) => {
    const shoe = draft("Blue shoe", { seedLabel: "Product", lastModifiedBy: { name: "Grace", email: "grace@navy.mil" } })

    const rows = selectDraftRows([draft("Other"), shoe], { ...ALL, search: ` ${search.toUpperCase()} ` })

    expect(titles(rows)).toEqual(["Blue shoe"])
  })

  it("keeps the rows that pass the filters of every column", () => {
    const drafts = [draft("Blue shoe"), draft("Blue hat", { seedLabel: "Product" }), draft("Red hat", { seedLabel: "Product" })]
    const filters = { title: contains("title", "blue"), seedLabel: contains("seedLabel", "product") }

    const rows = selectDraftRows(drafts, { ...ALL, filters })

    expect(titles(rows)).toEqual(["Blue hat"])
  })

  it("ignores a column whose filter has no conditions", () => {
    const rows = selectDraftRows([draft("Blue shoe")], { ...ALL, filters: { title: { ...contains("title", ""), conditions: [] } } })

    expect(titles(rows)).toEqual(["Blue shoe"])
  })

  it.each([
    [false, ["Ant", "bee", "Cat"]],
    [true, ["Cat", "bee", "Ant"]],
  ])("sorts by a column with desc %s and leaves the cached list as it was", (desc, expected) => {
    const drafts = [draft("bee"), draft("Cat"), draft("Ant")]

    const rows = selectDraftRows(drafts, { ...ALL, sorting: [{ id: "title", desc }] })

    expect(titles(rows)).toEqual(expected)
    expect(titles(drafts)).toEqual(["bee", "Cat", "Ant"])
  })

  it.each([
    [false, ["Yesterday", "Morning", "Evening"]],
    [true, ["Evening", "Morning", "Yesterday"]],
  ])("sorts drafts modified on the same day by time, with desc %s", (desc, expected) => {
    const at = (day: number, hour: number) => ({ updatedAt: Date.UTC(2026, 0, day, hour) / 1000 })
    const drafts = [draft("Evening", at(15, 20)), draft("Yesterday", at(14, 23)), draft("Morning", at(15, 8))]

    const rows = selectDraftRows(drafts, { ...ALL, sorting: [{ id: "updatedAt", desc }] })

    expect(titles(rows)).toEqual(expected)
  })

  it("sorts an author without a name by email", () => {
    const drafts = [draft("By Zoe", { lastModifiedBy: { name: "Zoe", email: "a@beech.local" } }), draft("By mail", { lastModifiedBy: { name: null, email: "bob@beech.local" } })]

    const rows = selectDraftRows(drafts, { ...ALL, sorting: [{ id: "lastModifiedBy", desc: false }] })

    expect(titles(rows)).toEqual(["By mail", "By Zoe"])
  })
})
