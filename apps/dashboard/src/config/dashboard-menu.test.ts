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
  return { viewAnalytics: false, readContent: false, manageSeeds: false, readMedia: false, ...overrides }
}

describe("getContentCategoryMenu (hide by permission)", () => {
  it("readContent: false ⇒ [] (axis one, zero-trust)", () => {
    expect(getContentCategoryMenu(t, gates({ readContent: false }))).toEqual([])
  })

  it("readContent: true ⇒ Drafts and Scheduled, with no Create New entry", () => {
    const items = getContentCategoryMenu(t, gates({ readContent: true }))

    expect(items.map((i) => i.url)).toEqual(["/drafts", "/scheduled"])
  })

  it("readMedia: true without readContent ⇒ only the Media library item, linking to /media-library", () => {
    const items = getContentCategoryMenu(t, gates({ readMedia: true, readContent: false }))

    expect(items.map((i) => i.url)).toEqual(["/media-library"])
  })

  it("readMedia: true with readContent: true ⇒ Media library after the two content items", () => {
    const items = getContentCategoryMenu(t, gates({ readMedia: true, readContent: true }))

    expect(items).toHaveLength(3)
    expect(items[2].url).toBe("/media-library")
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

describe("NavSection not-implemented rendering", () => {
  it("Scheduled shows a toast instead of linking, and there is no Create New entry", () => {
    const items = getContentCategoryMenu(t, gates({ readContent: true }))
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
    expect(screen.queryByText("sidebar.createNew")).toBeNull()
    expect(screen.queryByRole("link", { name: /sidebar.scheduled/i })).toBeNull()

    fireEvent.click(screen.getByText("sidebar.scheduled"))

    expect(toast.info).toHaveBeenCalledExactlyOnceWith("This feature is not implemented yet.")
  })
})
