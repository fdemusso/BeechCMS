// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { defineSeed, type DataTableWidgetConfig } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"

const mocked = vi.hoisted(() => ({ seeds: vi.fn() }))

vi.mock("@/features/shared", () => ({
  useSchema: () => ({ data: mocked.seeds() }),
  usePermissions: () => ({ can: () => true }),
}))
vi.mock("@/features/dashboard/components/widgets/data-table-widget", () => ({ DataTableWidget: () => null }))

import { BranchAliasSelect } from "@/features/dashboard/builder/config-fields"
import { DataTableConfigPanel } from "@/features/dashboard/registry/builtin/data-table-adapters"
import { StatConfigPanel } from "@/features/dashboard/registry/builtin/stat-adapters"

// Rule 3.5 exception: the panel needs a second content type to change to.
const notes = defineSeed({
  slug: "notes",
  label: "Notes",
  labelPlural: "Notes",
  displayNameAlias: "title",
  branches: [{ id: "br_01", alias: "title", label: "Note title", type: "text" }],
})
const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!

const changed = vi.fn()

function Panel({ initial }: { initial: DataTableWidgetConfig }) {
  const [config, setConfig] = useState(initial)
  return (
    <DataTableConfigPanel
      config={config}
      onChange={(next) => {
        changed(next)
        setConfig(next)
      }}
    />
  )
}

describe("data table settings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.seeds.mockReturnValue([posts, notes])
  })

  it("keeps the columns in the order in which they were chosen", async () => {
    const [first, second] = posts.branches

    render(<Panel initial={{ seedSlug: "posts" }} />)
    await userEvent.click(screen.getByRole("checkbox", { name: second.label }))
    await userEvent.click(screen.getByRole("checkbox", { name: first.label }))

    expect(changed).toHaveBeenLastCalledWith({ seedSlug: "posts", columns: [second.alias, first.alias] })
  })

  it("leaves the columns out when none is checked", async () => {
    render(<Panel initial={{ seedSlug: "notes", columns: ["title"] }} />)

    await userEvent.click(screen.getByRole("checkbox", { name: "Note title" }))

    expect(changed).toHaveBeenLastCalledWith({ seedSlug: "notes", columns: undefined })
  })

  it("clears the filters when the content type changes", async () => {
    render(<Panel initial={{ seedSlug: "notes", filters: [{ column: "title", op: "is_empty" }] }} />)

    await userEvent.click(screen.getByRole("combobox", { name: "Content type" }))
    await userEvent.click(await screen.findByRole("option", { name: posts.label }))

    expect(changed).toHaveBeenLastCalledWith({ seedSlug: "posts" })
  })
})

describe("number settings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.seeds.mockReturnValue([notes])
  })

  it("shows the period the number really counts when none was chosen", () => {
    render(<StatConfigPanel config={{ seedSlug: "notes" }} onChange={changed} />)

    expect(screen.getByRole("combobox", { name: "Time window" })).toHaveTextContent("Last month")
  })
})

describe("BranchAliasSelect", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.seeds.mockReturnValue([notes])
  })

  it("offers the creation date to group by", async () => {
    render(<BranchAliasSelect seedSlug="notes" value={undefined} onChange={changed} role="date" label="Group by" />)

    await userEvent.click(screen.getByRole("combobox", { name: "Group by" }))
    await userEvent.click(await screen.findByRole("option", { name: "Created" }))

    expect(changed).toHaveBeenCalledWith("created_at")
  })
})
