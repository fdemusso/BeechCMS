// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, options?: { count?: number }) => (options?.count === undefined ? key : `${key}:${options.count}`) }),
}))

import { TooltipProvider } from "@/components/ui/tooltip"
import type { MediaUploadItem, MediaUploadQueue } from "../../hooks/use-media-upload-queue"
import { MediaUploadPanel } from "../../components/media-upload-panel"

const item = (id: string, patch: Partial<MediaUploadItem> = {}): MediaUploadItem => ({
  id,
  fileName: `${id}.png`,
  status: "done",
  progress: 1,
  failure: null,
  ...patch,
})

const queueOf = (items: readonly MediaUploadItem[]): MediaUploadQueue => ({
  items,
  add: vi.fn(),
  dismiss: vi.fn(),
  clearFinished: vi.fn(),
})

const panel = (queue: MediaUploadQueue) => (
  <TooltipProvider>
    <MediaUploadPanel queue={queue} placement="page" />
  </TooltipProvider>
)

describe("MediaUploadPanel", () => {
  it("shows nothing while the queue is empty and leaves when it empties", () => {
    const { rerender } = render(panel(queueOf([])))
    expect(screen.queryByText("a.png")).not.toBeInTheDocument()

    rerender(panel(queueOf([item("a")])))
    expect(screen.getByText("a.png")).toBeInTheDocument()

    rerender(panel(queueOf([])))
    expect(screen.queryByText("a.png")).not.toBeInTheDocument()
  })

  it("counts the files in flight and offers no Close until they finish", () => {
    render(panel(queueOf([item("a"), item("b", { status: "uploading", progress: 0.4 }), item("c", { status: "queued", progress: null })])))

    expect(screen.getByText("mediaLibrary.upload.titleUploading:2")).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: "b.png" })).toHaveAttribute("aria-valuenow", "40")
    expect(screen.queryByRole("button", { name: "common.action.close" })).not.toBeInTheDocument()
  })

  it("names the failed files in the title, with the reason on the row", () => {
    render(panel(queueOf([item("a"), item("b", { status: "failed", failure: "storage" })])))

    expect(screen.getByText("mediaLibrary.upload.titleFailed:1")).toBeInTheDocument()
    expect(screen.getByText("mediaLibrary.upload.failure.storage")).toBeInTheDocument()
  })

  it("Close clears the finished files, Dismiss removes one", () => {
    const queue = queueOf([item("a")])
    render(panel(queue))

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.upload.dismiss" }))
    fireEvent.click(screen.getByRole("button", { name: "common.action.close" }))

    expect(queue.dismiss).toHaveBeenCalledWith("a")
    expect(queue.clearFinished).toHaveBeenCalledTimes(1)
  })

  it("collapses to its title and expands again", () => {
    render(panel(queueOf([item("a")])))

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.upload.collapse" }))
    expect(screen.queryByText("a.png")).not.toBeInTheDocument()
    expect(screen.getByText("mediaLibrary.upload.titleDone:1")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.upload.expand" }))
    expect(screen.getByText("a.png")).toBeInTheDocument()
  })
})
