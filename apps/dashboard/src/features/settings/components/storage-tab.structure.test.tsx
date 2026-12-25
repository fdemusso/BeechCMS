// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactElement } from "react"
import { describe, expect, it, vi } from "vitest"
import { render as renderBare, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import type { StorageStats } from "../types/settings.types"
import { SETTINGS_ENTRIES } from "../lib/settings-registry"

const GB = 1024 * 1024 * 1024
const stats: StorageStats = {
  totalBytes: 5 * GB, // half of the 10 GB allowance
  limitBytes: 10 * GB,
  fileCount: 8,
  mediaExposure: { state: "unknown", reason: "no-cdn", probedKey: null, cause: null, remediation: null },
}

vi.mock("../hooks/use-settings", () => ({
  useStorageStats: () => ({ data: stats, isLoading: false, isError: false }),
}))
vi.mock("@/features/shared", () => ({
  usePermissions: () => ({ canGlobally: (permission: string) => permission === "media:read" }),
}))

import { StorageTab } from "./storage-tab"

const render = (ui: ReactElement) => renderBare(<MemoryRouter>{ui}</MemoryRouter>)

describe("Storage markup", () => {
  it("is the sections of the sidebar bookmarks, in the same order, each opened by one heading", () => {
    render(<StorageTab />)
    const bookmarks = SETTINGS_ENTRIES.find((entry) => entry.id === "storage")!.sections.map((section) => section.id)
    expect(Array.from(document.querySelectorAll("section")).map((s) => s.id.replace("settings-section-", ""))).toEqual(bookmarks)
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Storage usage", "Unused files"])
  })

  it("never repeats an id", () => {
    render(<StorageTab />)
    const ids = Array.from(document.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("states what is stored as terms and values of a description list", () => {
    const { container } = render(<StorageTab />)
    const terms = Array.from(container.querySelectorAll("dt")).map((dt) => dt.textContent)
    expect(terms).toEqual(["Space used", "Files stored"])
    expect(container.querySelector("dl")).toHaveTextContent("5.00 GB")
    expect(container.querySelector("dl")).toHaveTextContent("8 total files")
  })

  it("says what the bar is measured against: a free allowance of the plan, not a size R2 has", () => {
    render(<StorageTab />)
    expect(screen.getByText(/R2 has no size cap of its own: 10 GB is the monthly free allowance/)).toBeInTheDocument()
  })

  it("gives the bar a name and a value, so it says more than its width", () => {
    render(<StorageTab />)
    const bar = screen.getByRole("progressbar", { name: "Share of the free allowance (10 GB)" })
    expect(bar).toHaveAttribute("aria-valuenow", "50")
  })
})
