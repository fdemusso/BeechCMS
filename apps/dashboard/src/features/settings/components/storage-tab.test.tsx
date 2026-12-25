// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"

const state = vi.hoisted(() => ({ permissions: new Set<string>() }))

vi.mock("../hooks/use-settings", () => ({ useStorageStats: vi.fn() }))
vi.mock("@/features/shared", () => ({
  usePermissions: () => ({ canGlobally: (permission: string) => state.permissions.has(permission) }),
}))

import { useStorageStats } from "../hooks/use-settings"
import { StorageTab } from "./storage-tab"
import type { StorageStats } from "../types/settings.types"

const meter: StorageStats = {
  totalBytes: 510,
  limitBytes: 10 * 1024 * 1024 * 1024,
  fileCount: 51,
  mediaExposure: { state: "unknown", reason: "no-cdn", probedKey: null, cause: null, remediation: null },
}

function renderTab() {
  return render(
    <MemoryRouter>
      <StorageTab />
    </MemoryRouter>,
  )
}

describe("StorageTab", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.permissions = new Set(["media:read"])
    vi.mocked(useStorageStats).mockReturnValue({ data: meter, isLoading: false, isError: false } as ReturnType<typeof useStorageStats>)
  })

  it("alerts that private files are publicly reachable, naming the file the check used", () => {
    vi.mocked(useStorageStats).mockReturnValue({
      data: { ...meter, mediaExposure: { state: "exposed", reason: "cdn-serves-private-file", probedKey: "media/id-card.pdf", cause: "c", remediation: "r" } },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useStorageStats>)

    renderTab()

    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("Private files are publicly reachable")
    expect(alert).toHaveTextContent("media/id-card.pdf")
    expect(alert).toHaveTextContent("Point the CDN origin at the BeechCMS Worker")
  })

  it.each(["unknown", "not_exposed"] as const)("shows no exposure alert when the state is %s", (state) => {
    vi.mocked(useStorageStats).mockReturnValue({
      data: { ...meter, mediaExposure: { ...meter.mediaExposure, state } },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useStorageStats>)

    renderTab()

    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("links Review unused files to /media-library?unused=true for a media:read holder", () => {
    renderTab()

    const link = screen.getByRole("link", { name: "Review unused files" })

    expect(link).toHaveAttribute("href", "/media-library?unused=true")
  })

  it("shows no unused files section without media:read", () => {
    state.permissions = new Set()

    renderTab()

    expect(screen.queryByRole("link", { name: "Review unused files" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Unused files" })).not.toBeInTheDocument()
  })

  it("shows the load error and no sections when the meter cannot be read", () => {
    vi.mocked(useStorageStats).mockReturnValue({ data: undefined, isLoading: false, isError: true } as ReturnType<typeof useStorageStats>)

    const { container } = renderTab()

    expect(screen.getByRole("alert")).toBeInTheDocument()
    expect(container.querySelectorAll("section")).toHaveLength(0)
  })
})
