// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { CANONICAL_SEEDS } from "@beechcms/testing"
import type { Seed } from "@beechcms/core"
import type { ViewLayout } from "@/features/shared"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { KanbanSettingsSection } from "../../components/kanban-settings-section"

// Drafts make a seed kanban-incompatible; with them off, "priority" (br_11, single choice with options) is the only axis candidate.
const posts: Seed = { ...CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!, allowDrafts: false }

function makeLayout(overrides: Partial<ViewLayout> = {}): ViewLayout {
  return {
    groupBy: null,
    setGroupBy: vi.fn(),
    dateGroupPrecision: { year: true, month: true, day: false },
    setDateGroupPrecision: vi.fn(),
    columnVisibility: {},
    setColumnVisibility: vi.fn(),
    columnOrder: [],
    setColumnOrder: vi.fn(),
    density: "normal",
    setDensity: vi.fn(),
    conditionalFormats: [],
    setConditionalFormats: vi.fn(),
    folders: undefined,
    setFolders: vi.fn(),
    kanban: { axisBranchId: null, sort: null },
    setKanban: vi.fn(),
    card: undefined,
    setCard: vi.fn(),
    ...overrides,
  }
}

// The real Radix menu, not a stand-in: whether its keyboard navigation reaches an item is part of the contract.
function renderSection(seed: Seed, layout: ViewLayout, onClose = vi.fn(), onOpenConfigDialog = vi.fn()) {
  render(
    <DropdownMenu open>
      <DropdownMenuTrigger>host</DropdownMenuTrigger>
      <DropdownMenuContent>
        <KanbanSettingsSection seed={seed} layout={layout} onClose={onClose} onOpenConfigDialog={onOpenConfigDialog} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
  return { onClose, onOpenConfigDialog }
}

/** Opens a submenu from the keyboard; Radix moves the focus to its first item. */
async function openSubmenu(name: string) {
  screen.getByRole("menuitem", { name }).focus()
  await userEvent.keyboard("{ArrowRight}")
  await screen.findByRole("menu", { name })
}

describe("KanbanSettingsSection", () => {
  it("lists the seed's axis candidates under group-by", async () => {
    renderSection(posts, makeLayout())

    await openSubmenu("Group by column")

    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["Priority"])
  })

  it.each([
    ["the mouse", () => userEvent.click(screen.getByRole("menuitemradio", { name: "Priority" }))],
    ["the keyboard", () => userEvent.keyboard("{Enter}")],
  ])("picking Priority with %s sets the axis and closes the menu", async (_input, pick) => {
    const setKanban = vi.fn()
    const { onClose } = renderSection(posts, makeLayout({ setKanban }))
    await openSubmenu("Group by column")

    await pick()

    expect(setKanban).toHaveBeenCalledExactlyOnceWith({
      axisBranchId: "br_11",
      sort: null,
      hiddenColumnValues: [],
      collapsedColumnValues: [],
    })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("marks the current axis as checked", async () => {
    renderSection(posts, makeLayout({ kanban: { axisBranchId: "br_11", sort: null } }))

    await openSubmenu("Group by column")

    expect(screen.getByRole("menuitemradio", { name: "Priority" })).toBeChecked()
  })

  it("hiding a column from the keyboard stores its value and keeps the menu open", async () => {
    const setKanban = vi.fn()
    const { onClose } = renderSection(posts, makeLayout({ kanban: { axisBranchId: "br_11", sort: null }, setKanban }))
    await openSubmenu("Visible columns")

    await userEvent.keyboard("{ArrowDown}{Enter}")

    expect(setKanban).toHaveBeenCalledExactlyOnceWith({
      axisBranchId: "br_11",
      sort: null,
      hiddenColumnValues: ["high"],
      collapsedColumnValues: [],
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole("menu", { name: "Visible columns" })).toBeInTheDocument()
  })

  it("picking the compact card size from the keyboard stores it and keeps the menu open", async () => {
    const setKanban = vi.fn()
    renderSection(posts, makeLayout({ setKanban }))
    await openSubmenu("Card display")

    await userEvent.keyboard("{ArrowDown}{Enter}")

    expect(setKanban).toHaveBeenCalledExactlyOnceWith({ axisBranchId: null, sort: null, cardSize: "compact" })
    expect(screen.getByRole("menu", { name: "Card display" })).toBeInTheDocument()
  })

  it("renders nothing for canonical posts as-is, since drafts leave it kanban-incompatible", () => {
    const original = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!

    const { container } = render(
      <KanbanSettingsSection seed={original} layout={makeLayout()} onClose={vi.fn()} onOpenConfigDialog={vi.fn()} />
    )

    expect(container).toBeEmptyDOMElement()
  })

  it("Configure card layout opens the dialog and closes the menu", async () => {
    const { onClose, onOpenConfigDialog } = renderSection(posts, makeLayout())

    await userEvent.click(screen.getByRole("menuitem", { name: "Configure card layout" }))

    expect(onOpenConfigDialog).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })
})
