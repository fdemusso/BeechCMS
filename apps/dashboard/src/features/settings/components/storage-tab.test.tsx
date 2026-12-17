// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

vi.mock("../hooks/use-settings", () => ({ useStorageStats: vi.fn(), useDeleteOrphans: vi.fn() }))

import { useDeleteOrphans, useStorageStats } from "../hooks/use-settings"
import { StorageTab } from "./storage-tab"
import type { StorageStats } from "../types/settings.types"

const firstPage: StorageStats = {
  totalBytes: 510,
  limitBytes: 10 * 1024 * 1024 * 1024,
  fileCount: 51,
  orphanTotal: 51,
  orphanBytes: 510,
  orphanOffset: 0,
  orphanLimit: 50,
  mediaExposure: { state: "unknown", reason: "no-cdn", probedKey: null, cause: null, remediation: null },
  orphans: Array.from({ length: 50 }, (_, index) => ({
    key: `media/file-${50 - index}.png`,
    filename: `file-${50 - index}.png`,
    mime_type: "image/png",
    size_bytes: 10,
    uploaded_by: "user-1",
    created_at: 50 - index,
  })),
}

describe("StorageTab", () => {
  const deleteOrphans = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useDeleteOrphans).mockReturnValue({ mutate: deleteOrphans, isPending: false } as unknown as ReturnType<typeof useDeleteOrphans>)
    vi.mocked(useStorageStats).mockImplementation(offset => ({
      data: offset === 0 ? firstPage : {
        ...firstPage,
        orphanOffset: 50,
        orphans: [{ key: "media/file-0.png", filename: "file-0.png", mime_type: "image/png", size_bytes: 10, uploaded_by: "user-1", created_at: 0 }],
      },
      isLoading: false,
      isError: false,
    }) as ReturnType<typeof useStorageStats>)
  })

  it("alerts that private files are publicly reachable, naming the file the check used", () => {
    vi.mocked(useStorageStats).mockReturnValue({
      data: { ...firstPage, mediaExposure: { state: "exposed", reason: "cdn-serves-private-file", probedKey: "media/id-card.pdf", cause: "c", remediation: "r" } },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useStorageStats>)

    render(<StorageTab />)

    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("Private files are publicly reachable")
    expect(alert).toHaveTextContent("media/id-card.pdf")
    expect(alert).toHaveTextContent("Point the CDN origin at the BeechCMS Worker")
  })

  it.each(["unknown", "not_exposed"] as const)("shows no exposure alert when the state is %s", (state) => {
    vi.mocked(useStorageStats).mockReturnValue({
      data: { ...firstPage, mediaExposure: { ...firstPage.mediaExposure, state } },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useStorageStats>)

    render(<StorageTab />)

    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("loads the next orphan page when the user selects Next", () => {
    render(<StorageTab />)

    fireEvent.click(screen.getByRole("button", { name: "Next" }))

    expect(useStorageStats).toHaveBeenLastCalledWith(50)
    expect(screen.getByText("file-0.png")).toBeInTheDocument()
    expect(screen.queryByText("No orphan files found")).not.toBeInTheDocument()
  })

  it("keeps Previous available when the orphan count drops to the page size while browsing page 2", () => {
    render(<StorageTab />)
    vi.mocked(useStorageStats).mockImplementation(offset => ({
      data: { ...firstPage, orphanTotal: 50, orphanOffset: offset, orphans: [] },
      isLoading: false,
      isError: false,
    }) as unknown as ReturnType<typeof useStorageStats>)

    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    fireEvent.click(screen.getByRole("button", { name: "Previous" }))

    expect(useStorageStats).toHaveBeenLastCalledWith(0)
  })

  it("deletes only the reviewed orphans once the user confirms", () => {
    render(<StorageTab />)
    fireEvent.click(screen.getByRole("checkbox", { name: "Select file-50.png" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Select file-48.png" }))
    fireEvent.click(screen.getByRole("button", { name: "Delete 2 selected" }))

    fireEvent.click(screen.getByRole("button", { name: "Delete" }))

    expect(deleteOrphans).toHaveBeenCalledTimes(1)
    expect(deleteOrphans.mock.calls[0][0]).toEqual(["media/file-50.png", "media/file-48.png"])
  })

  it("clears the selection when the user changes page, so no unseen key is submitted", () => {
    render(<StorageTab />)
    fireEvent.click(screen.getByRole("checkbox", { name: "Select file-50.png" }))

    fireEvent.click(screen.getByRole("button", { name: "Next" }))

    expect(screen.queryByRole("button", { name: /selected$/ })).not.toBeInTheDocument()
    expect(deleteOrphans).not.toHaveBeenCalled()
  })

  describe("with six orphans over pages of two", () => {
    const orphan = (n: number) => ({ key: `media/o-${n}.png`, filename: `o-${n}.png`, mime_type: "image/png", size_bytes: 10, uploaded_by: "user-1", created_at: n })
    const pageAt = (offset: number): StorageStats => ({
      totalBytes: 60, limitBytes: 10 * 1024 * 1024 * 1024, fileCount: 6, orphanTotal: 6, orphanBytes: 60, orphanOffset: offset, orphanLimit: 2,
      mediaExposure: firstPage.mediaExposure,
      orphans: [orphan(offset), orphan(offset + 1)],
    })

    beforeEach(() => {
      vi.mocked(useStorageStats).mockImplementation(offset => ({ data: pageAt(offset ?? 0), isLoading: false, isError: false }) as ReturnType<typeof useStorageStats>)
      deleteOrphans.mockImplementation((_keys: string[], options: { onSuccess?: () => void }) => options.onSuccess?.())
    })

    function deleteBothOnPage(offset: number) {
      render(<StorageTab />)
      for (let reached = 0; reached < offset; reached += 2) fireEvent.click(screen.getByRole("button", { name: "Next" }))
      fireEvent.click(screen.getByRole("checkbox", { name: `Select o-${offset}.png` }))
      fireEvent.click(screen.getByRole("checkbox", { name: `Select o-${offset + 1}.png` }))
      fireEvent.click(screen.getByRole("button", { name: "Delete 2 selected" }))
      fireEvent.click(screen.getByRole("button", { name: "Delete" }))
    }

    it("stays on the same offset after emptying an intermediate page, where the next orphans slide in", () => {
      deleteBothOnPage(2)

      expect(useStorageStats).toHaveBeenLastCalledWith(2)
    })

    it("steps back one page after emptying the last page, which no longer exists", () => {
      deleteBothOnPage(4)

      expect(useStorageStats).toHaveBeenLastCalledWith(2)
    })

    it("disables the confirm action while a delete is in flight", () => {
      const { rerender } = render(<StorageTab />)
      fireEvent.click(screen.getByRole("checkbox", { name: "Select o-0.png" }))
      fireEvent.click(screen.getByRole("button", { name: "Delete 1 selected" }))
      vi.mocked(useDeleteOrphans).mockReturnValue({ mutate: deleteOrphans, isPending: true } as unknown as ReturnType<typeof useDeleteOrphans>)

      rerender(<StorageTab />)

      expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled()
    })
  })
})
