// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from "vitest"
import { createElement } from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { toast } from "sonner"
import { MemoryRouter } from "react-router-dom"
import { getStaticMenu, getContentCategoryMenu, type MenuGates } from "@/config/dashboard-menu"
import { NavSection } from "@/features/navigation/components/nav-section"
import { SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"

vi.mock("sonner", () => ({ toast: { info: vi.fn() } }))

const t = (key: string) => key

function gates(overrides: Partial<MenuGates> = {}): MenuGates {
  return { viewAnalytics: false, readContent: false, createContent: false, manageSeeds: false, readMedia: false, ...overrides }
}

describe("getContentCategoryMenu (HIDE/DISABLE split)", () => {
  it("readContent: false ⇒ [] (axis one, zero-trust)", () => {
    expect(getContentCategoryMenu(t, gates({ readContent: false }))).toEqual([])
  })

  it("readContent: true, createContent: false ⇒ 3 items, Create New disabled with a reason (axis two, present not filtered)", () => {
    const items = getContentCategoryMenu(t, gates({ readContent: true, createContent: false }))
    expect(items).toHaveLength(3)
    const createNew = items.find((i) => i.url === "/content/create-new")
    expect(createNew?.disabled).toBe(true)
    expect(createNew?.disabledReason).toBeTruthy()
  })

  it("readContent: true, createContent: true ⇒ 3 items, none disabled", () => {
    const items = getContentCategoryMenu(t, gates({ readContent: true, createContent: true }))
    expect(items).toHaveLength(3)
    expect(items.every((i) => !i.disabled)).toBe(true)
  })

  it("readMedia: true without readContent ⇒ only the Media library item, linking to /media-library", () => {
    const items = getContentCategoryMenu(t, gates({ readMedia: true, readContent: false }))

    expect(items.map((i) => i.url)).toEqual(["/media-library"])
  })

  it("readMedia: true with readContent: true ⇒ Media library after the three content items", () => {
    const items = getContentCategoryMenu(t, gates({ readMedia: true, readContent: true }))

    expect(items).toHaveLength(4)
    expect(items[3].url).toBe("/media-library")
  })
})

describe("getStaticMenu (axis one)", () => {
  it("viewAnalytics: false ⇒ Dashboard only, no disabled Analytics entry", () => {
    const items = getStaticMenu(t, gates({ viewAnalytics: false }))
    expect(items).toHaveLength(1)
    expect(items[0].title).toBe("Dashboard")
    expect(items.some((i) => i.url === "/analytics")).toBe(false)
  })

  it("viewAnalytics: true ⇒ Dashboard + Analytics", () => {
    const items = getStaticMenu(t, gates({ viewAnalytics: true }))
    expect(items).toHaveLength(2)
    expect(items.some((i) => i.url === "/analytics")).toBe(true)
  })
})

describe("NavSection disabled rendering", () => {
  it("a disabled item renders no anchor/link and carries aria-disabled=true", () => {
    const items = getContentCategoryMenu(t, gates({ readContent: true, createContent: false }))
    render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          TooltipProvider,
          null,
          createElement(SidebarProvider, null, createElement(NavSection, { items })),
        ),
      ),
    )
    expect(screen.queryByRole("link", { name: /sidebar.createNew/i })).toBeNull()
    const disabledButton = screen.getByText("sidebar.createNew").closest("button")
    expect(disabledButton).toHaveAttribute("aria-disabled", "true")
  })
})

describe("NavSection not-implemented rendering", () => {
  it("Scheduled and Create New show a toast instead of linking", () => {
    const items = getContentCategoryMenu(t, gates({ readContent: true, createContent: true }))
    render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          TooltipProvider,
          null,
          createElement(SidebarProvider, null, createElement(NavSection, { items })),
        ),
      ),
    )
    expect(screen.queryByRole("link", { name: /sidebar.scheduled/i })).toBeNull()
    expect(screen.queryByRole("link", { name: /sidebar.createNew/i })).toBeNull()

    fireEvent.click(screen.getByText("sidebar.scheduled"))
    fireEvent.click(screen.getByText("sidebar.createNew"))

    expect(toast.info).toHaveBeenCalledTimes(2)
    expect(toast.info).toHaveBeenCalledWith("This feature is not implemented yet.")
  })
})
