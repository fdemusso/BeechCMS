// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { beforeEach, describe, expect, it } from "vitest"
import { renderHook } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { Seed } from "@beechcms/core"
import { useKanbanEntrySync } from "../../hooks/use-kanban-entry-sync"
import type { SavedEntryInfo } from "../../types"

const seed = {
  branches: [
    { id: "br_11", alias: "status_axis", label: "Status", type: "tags", multiple: true, options: [{ value: "todo", color: "#64748b" }, { value: "done", color: "#64748b" }] },
    { id: "br_12", alias: "featured", label: "Featured", type: "boolean" },
  ],
} as unknown as Seed

const columnsOf: Record<string, (string | null)[]> = { br_11: ["todo", "done", null], br_12: ["false", "true", null] }

describe("useKanbanEntrySync", () => {
  let client: QueryClient

  beforeEach(() => {
    client = new QueryClient()
    for (const [axisBranchId, values] of Object.entries(columnsOf)) {
      for (const value of values) client.setQueryData(["kanban", "articles", axisBranchId, value], { pages: [{ items: [] }] })
    }
  })

  function save(info: SavedEntryInfo, axisBranchId: string | null = "br_11", current: Seed | undefined = seed) {
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useKanbanEntrySync(current, "articles", axisBranchId), { wrapper })
    result.current(info)
  }

  const staleColumns = () =>
    client.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey[3])

  it.each<[string, string, unknown, (string | null)[]]>([
    ["the column of the saved value", "br_11", "done", ["done"]],
    ["every column of a multiple value", "br_11", ["todo", "done"], ["todo", "done"]],
    ["the null column for an empty list", "br_11", [], [null]],
    ["the null column for an empty value", "br_11", "", [null]],
    ["the null column for a value that is no longer an option", "br_11", "archived", [null]],
    ["the column of a boolean true", "br_12", true, ["true"]],
    ["the column of a boolean false", "br_12", false, ["false"]],
  ])("a created entry reloads %s", (_name, axisBranchId, value, expected) => {
    const alias = axisBranchId === "br_11" ? "status_axis" : "featured"

    save({ isCreate: true, data: { [alias]: value } }, axisBranchId)

    expect(staleColumns()).toEqual(expected)
  })

  it("an edited entry also reloads the column it was shown in", () => {
    client.setQueryData(["kanban", "articles", "br_11", "todo"], { pages: [{ items: [{ id: "e1" }] }] })

    save({ isCreate: false, entryId: "e1", data: { status_axis: "done" } })

    expect(staleColumns()).toEqual(["todo", "done"])
  })

  it.each<[string, string | null, Seed | undefined]>([
    ["before the seed is loaded", "br_11", undefined],
    ["without an axis", null, seed],
    ["with an axis the seed no longer has", "br_99", seed],
  ])("reloads nothing %s", (_name, axisBranchId, current) => {
    const { result } = renderHook(() => useKanbanEntrySync(current, "articles", axisBranchId), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    })

    result.current({ isCreate: true, data: { status_axis: "done" } })

    expect(staleColumns()).toEqual([])
  })
})
