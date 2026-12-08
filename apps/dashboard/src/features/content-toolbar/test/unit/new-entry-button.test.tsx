// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

import { TooltipProvider } from "@/components/ui/tooltip"
import { NewEntryButton } from "@/features/content-toolbar/toolbar-components/new-entry-button"
import type { NewEntryTemplateMenu } from "@/features/content-toolbar"

const WEEKLY_ID = "5c1e8a40-7d2b-4f63-9a0e-3b4d5c6e7f81"
const LAUNCH_ID = "a9d3f7b2-1c48-4e65-8b0a-6f2e9d1c3a74"

describe("NewEntryButton", () => {
  function menu(overrides: Partial<NewEntryTemplateMenu> = {}): NewEntryTemplateMenu {
    return {
      templates: [
        { id: WEEKLY_ID, name: "Weekly digest" },
        { id: LAUNCH_ID, name: "Product launch" },
      ],
      isError: false,
      canManage: true,
      onApply: vi.fn(),
      onNewTemplate: vi.fn(),
      onEdit: vi.fn(),
      onDelete: vi.fn(),
      ...overrides,
    }
  }

  function renderButton(props: { templateMenu?: NewEntryTemplateMenu; onCreate?: () => void; canCreate?: boolean }) {
    return render(
      <TooltipProvider>
        <NewEntryButton
          canCreate={props.canCreate ?? true}
          onCreate={props.onCreate ?? vi.fn()}
          seedLabel="Posts"
          templateMenu={props.templateMenu}
        />
      </TooltipProvider>
    )
  }

  async function openMenu() {
    fireEvent.pointerDown(screen.getByRole("button", { name: /templates/i }))
    await screen.findByText("Templates for Posts")
  }

  it("creates an entry when the user clicks New", () => {
    const onCreate = vi.fn()
    renderButton({ templateMenu: menu(), onCreate })

    fireEvent.click(screen.getByText("New"))

    expect(onCreate).toHaveBeenCalledTimes(1)
  })

  it("lists the content type's templates by name, in the given order, under Templates for Posts", async () => {
    renderButton({ templateMenu: menu({ canManage: false }) })

    await openMenu()

    const items = screen.getAllByRole("menuitem").map((item) => item.textContent?.replace(/\s+/g, " ").trim())
    expect(items).toEqual(["Weekly digest", "Product launch"])
  })

  it("calls onApply with the template's id, and not onCreate, when a template is picked", async () => {
    const onCreate = vi.fn()
    const templateMenu = menu({ canManage: false })
    renderButton({ templateMenu, onCreate })
    await openMenu()

    fireEvent.click(screen.getByRole("menuitem", { name: "Product launch" }))

    expect(templateMenu.onApply).toHaveBeenCalledWith(LAUNCH_ID)
    expect(onCreate).not.toHaveBeenCalled()
  })

  it("shows the authoring description and a New template item to a content:update holder when there is no template", async () => {
    renderButton({ templateMenu: menu({ templates: [] }) })

    await openMenu()

    expect(screen.getByText("Create a reusable entry template for this content type.")).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: /new template/i })).toBeInTheDocument()
  })

  it("shows the read-only empty state and no New template item to a caller without content:update", async () => {
    renderButton({ templateMenu: menu({ templates: [], canManage: false }) })

    await openMenu()

    expect(screen.getByText(/No templates yet/)).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: /new template/i })).not.toBeInTheDocument()
  })

  it("calls onNewTemplate when New template is clicked", async () => {
    const templateMenu = menu()
    renderButton({ templateMenu })
    await openMenu()

    fireEvent.click(screen.getByRole("menuitem", { name: /new template/i }))

    expect(templateMenu.onNewTemplate).toHaveBeenCalledTimes(1)
  })

  it("gives a content:update holder one actions control per template, named Actions for <name>", async () => {
    renderButton({ templateMenu: menu() })

    await openMenu()

    expect(screen.getByRole("menuitem", { name: "Actions for Weekly digest" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "Actions for Product launch" })).toBeInTheDocument()
  })

  it("applies a template on one click when its name is picked by a content:update holder", async () => {
    const templateMenu = menu()
    renderButton({ templateMenu })
    await openMenu()

    fireEvent.click(screen.getByRole("menuitem", { name: "Weekly digest" }))

    expect(templateMenu.onApply).toHaveBeenCalledWith(WEEKLY_ID)
    expect(templateMenu.onEdit).not.toHaveBeenCalled()
  })

  it("calls onEdit with the template's id when Edit template is picked", async () => {
    const templateMenu = menu()
    renderButton({ templateMenu })
    await openMenu()
    const actions = screen.getByRole("menuitem", { name: "Actions for Product launch" })
    actions.focus()
    fireEvent.keyDown(actions, { key: "ArrowRight" })

    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit template" }))

    expect(templateMenu.onEdit).toHaveBeenCalledWith(LAUNCH_ID)
    expect(templateMenu.onApply).not.toHaveBeenCalled()
  })

  it("calls onDelete with the template's id and nothing else when Delete template is picked", async () => {
    const templateMenu = menu()
    renderButton({ templateMenu })
    await openMenu()
    const actions = screen.getByRole("menuitem", { name: "Actions for Weekly digest" })
    actions.focus()
    fireEvent.keyDown(actions, { key: "ArrowRight" })

    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete template" }))

    expect(templateMenu.onDelete).toHaveBeenCalledWith(WEEKLY_ID)
    expect(templateMenu.onEdit).not.toHaveBeenCalled()
    expect(templateMenu.onApply).not.toHaveBeenCalled()
  })

  it("shows the limit note, and no New template item, when the content type has 20 templates", async () => {
    // 20 is MAX_ENTRY_TEMPLATES_PER_SEED in @beechcms/core.
    const templates = Array.from({ length: 20 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      name: `Template ${index + 1}`,
    }))
    renderButton({ templateMenu: menu({ templates }) })

    await openMenu()

    expect(screen.getByText("This content type has the maximum of 20 templates.")).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: /new template/i })).not.toBeInTheDocument()
  })

  it("shows the load error, and no template item, when the list failed", async () => {
    renderButton({ templateMenu: menu({ templates: undefined, isError: true, canManage: false }) })

    await openMenu()

    expect(screen.getByText("Could not load the templates")).toBeInTheDocument()
    expect(screen.queryAllByRole("menuitem")).toHaveLength(0)
  })

  it("renders only the New button, with no templates trigger, when templateMenu is omitted", () => {
    renderButton({})

    expect(screen.getByText("New").closest("button")).toBeEnabled()
    expect(screen.queryByRole("button", { name: /templates/i })).not.toBeInTheDocument()
  })

  it("disables both buttons without content:create", () => {
    renderButton({ templateMenu: menu(), canCreate: false })

    expect(screen.getByText("New").closest("button")).toBeDisabled()
    expect(screen.getByRole("button", { name: /templates/i })).toBeDisabled()
  })

  it("explains the missing permission in the active language", async () => {
    renderButton({ templateMenu: menu(), canCreate: false })

    fireEvent.pointerMove(screen.getByText("New").closest("span")!, { pointerType: "mouse" })

    expect(await screen.findByRole("tooltip")).toHaveTextContent("You don't have permission to create entries here")
  })
})
