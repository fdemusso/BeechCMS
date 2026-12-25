// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter } from "react-router-dom"
import type { MediaLibraryFile, MediaUsageReport } from "@beechcms/core"

const VIEWER_ID = "11111111-1111-4111-8111-111111111111"

vi.mock("../../api/media-library.api", () => ({ fetchMediaFileUsage: vi.fn() }))
vi.mock("@/features/shared", () => ({
  usePermissions: () => ({ canGlobally: () => false }),
  useMe: () => ({ data: { id: VIEWER_ID } }),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { TooltipProvider } from "@/components/ui/tooltip"
import { ApiError } from "@/lib/http/api-error"
import { fetchMediaFileUsage } from "../../api/media-library.api"
import { MediaFileDetails, type MediaFileDetailsProps } from "../../components/media-file-details"

const FOLDER_ID = "22222222-2222-4222-8222-222222222222"
const NO_USAGE: MediaUsageReport = { key: "photo.png", total: 0, sources: [], hiddenCount: 0 }

function file(overrides: Partial<MediaLibraryFile> = {}): MediaLibraryFile {
  return {
    key: "1700000000-ab12cd34-photo.png",
    url: "/api/media/1700000000-ab12cd34-photo.png",
    name: "photo.png",
    displayName: null,
    filename: "photo.png",
    mimeType: "image/png",
    type: "image",
    sizeBytes: 2048,
    uploadedBy: VIEWER_ID,
    createdAt: 1700000000,
    folderId: null,
    folderPath: [],
    usageCount: null,
    ...overrides,
  }
}

function renderDetails(shown: MediaLibraryFile, props: Partial<MediaFileDetailsProps> = {}) {
  const onClose = vi.fn()
  const onOpenFolder = vi.fn()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidate = vi.spyOn(queryClient, "invalidateQueries")
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TooltipProvider>
          <MediaFileDetails file={shown} onClose={onClose} onOpenFolder={onOpenFolder} {...props} />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { onClose, onOpenFolder, invalidate }
}

describe("MediaFileDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fetchMediaFileUsage).mockResolvedValue(NO_USAGE)
  })

  it("shows type, size, the folder path and the original name of a renamed file", async () => {
    const folderPath = [{ id: FOLDER_ID, name: "Press" }]
    renderDetails(file({ displayName: "Hero", name: "Hero", folderId: FOLDER_ID, folderPath }))

    expect(screen.getByText("mediaLibrary.toolbar.type.image · image/png")).toBeInTheDocument()
    expect(screen.getByText("2.0 KB")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Press" })).toBeInTheDocument()
    expect(screen.getByText("mediaLibrary.details.facts.originalName")).toBeInTheDocument()
    expect(screen.getByText("photo.png")).toBeInTheDocument()
    await screen.findByText("mediaLibrary.usage.none")
  })

  it("omits the original name for a file that was never renamed", async () => {
    renderDetails(file())

    await screen.findByText("mediaLibrary.usage.none")

    expect(screen.queryByText("mediaLibrary.details.facts.originalName")).not.toBeInTheDocument()
  })

  it("opens the folder of the file and closes the panel when the folder is activated", async () => {
    const { onOpenFolder, onClose } = renderDetails(file({ folderId: FOLDER_ID, folderPath: [{ id: FOLDER_ID, name: "Press" }] }))

    fireEvent.click(screen.getByRole("button", { name: "Press" }))

    expect(onOpenFolder).toHaveBeenCalledWith(FOLDER_ID)
    expect(onClose).toHaveBeenCalledTimes(1)
    await screen.findByText("mediaLibrary.usage.none")
  })

  it.each([
    ["the viewer's id", VIEWER_ID, "mediaLibrary.details.uploader.you"],
    ["an empty id", "", "mediaLibrary.details.uploader.unknown"],
    ["another user's id", "99999999-9999-4999-8999-999999999999", "mediaLibrary.details.uploader.other"],
  ])("reads the uploader for %s", async (_label, uploadedBy, expected) => {
    renderDetails(file({ uploadedBy }))

    expect(screen.getByText(expected)).toBeInTheDocument()
    await screen.findByText("mediaLibrary.usage.none")
  })

  it("writes the absolute URL of the file to the clipboard on Copy link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    renderDetails(file())

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.details.copyLink" }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/api/media/1700000000-ab12cd34-photo.png`))
    await screen.findByText("mediaLibrary.usage.none")
  })

  it.each([
    ["an image", file({ type: "image", mimeType: "image/png" }), "img"],
    ["a video", file({ type: "video", mimeType: "video/mp4" }), "video"],
  ])("renders %s as its own element", async (_label, shown, selector) => {
    renderDetails(shown)

    expect(document.querySelector(selector)).not.toBeNull()
    await screen.findByText("mediaLibrary.usage.none")
  })

  it("shows the pixel dimensions once the image has loaded", async () => {
    renderDetails(file())
    const image = document.querySelector("img") as HTMLImageElement
    Object.defineProperty(image, "naturalWidth", { value: 1920 })
    Object.defineProperty(image, "naturalHeight", { value: 1080 })

    fireEvent.load(image)

    expect(await screen.findByText("1920 × 1080 px")).toBeInTheDocument()
    await screen.findByText("mediaLibrary.usage.none")
  })

  it("renders a PDF as the document icon with no iframe, image, video or audio", async () => {
    renderDetails(file({ type: "document", mimeType: "application/pdf", name: "brief.pdf" }))

    await screen.findByText("mediaLibrary.usage.none")

    expect(document.querySelector("iframe, img, video, audio, embed, object")).toBeNull()
  })

  it("replaces the body with errors.fileGone on a usage 404 and refreshes the library queries once", async () => {
    vi.mocked(fetchMediaFileUsage).mockRejectedValue(new ApiError(404, { error: "media_file_not_found" }))
    const { invalidate } = renderDetails(file())

    expect(await screen.findByText("mediaLibrary.errors.fileGone")).toBeInTheDocument()

    expect(screen.queryByText("mediaLibrary.details.usedBy")).not.toBeInTheDocument()
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["media-library"] })
  })

  it("shows details.usageUnavailable on a usage 503 and Retry fetches the usage again", async () => {
    vi.mocked(fetchMediaFileUsage).mockRejectedValueOnce(new ApiError(503, { error: "media_usage_unavailable" }))
    renderDetails(file())
    await screen.findByText("mediaLibrary.details.usageUnavailable")

    fireEvent.click(screen.getByRole("button", { name: "common.retry" }))

    await screen.findByText("mediaLibrary.usage.none")
    expect(fetchMediaFileUsage).toHaveBeenCalledTimes(2)
  })

  it("renders no Rename, Move or Delete when no handler is given", async () => {
    renderDetails(file())

    await screen.findByText("mediaLibrary.usage.none")

    expect(screen.queryByRole("button", { name: "mediaLibrary.actions.rename" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.actions.moveTo" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.actions.delete" })).not.toBeInTheDocument()
  })

  it("renders Rename, Move and Delete when their handlers are given", async () => {
    renderDetails(file(), { onRename: vi.fn(), onMove: vi.fn(), onDelete: vi.fn() })

    await screen.findByText("mediaLibrary.usage.none")

    expect(screen.getByRole("button", { name: "mediaLibrary.actions.rename" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "mediaLibrary.actions.moveTo" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "mediaLibrary.actions.delete" })).toBeInTheDocument()
  })
})
