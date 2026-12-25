// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { MediaLibraryFile } from "@beechcms/core"

const granted = vi.hoisted(() => ({ permissions: new Set<string>() }))

vi.mock("../../api/media-library.api", () => ({
  fetchMediaFiles: vi.fn(),
  fetchMediaFolders: vi.fn(),
  lookupMediaFiles: vi.fn(),
  createMediaFolder: vi.fn(),
  updateMediaFolder: vi.fn(),
  deleteMediaFolder: vi.fn(),
  renameMediaFile: vi.fn(),
  moveMediaFiles: vi.fn(),
  fetchMediaFileUsage: vi.fn(),
  deleteMediaFiles: vi.fn(),
}))
vi.mock("@/lib/upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload")>()),
  uploadMediaFile: vi.fn(),
}))
vi.mock("@/features/shared", () => ({
  usePermissions: () => ({ canGlobally: (permission: string) => granted.permissions.has(permission) }),
  useMe: () => ({ data: { id: "99999999-9999-4999-8999-999999999999" } }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from "sonner"
import type { MediaPickerProps } from "@/components/fields/types"
import { TooltipProvider } from "@/components/ui/tooltip"
import { uploadMediaFile, type UploadedMedia } from "@/lib/upload"
import { fetchMediaFiles, fetchMediaFolders, lookupMediaFiles } from "../../api/media-library.api"
import { MediaPickerDialog } from "../../components/media-picker-dialog"

function file(name: string, overrides: Partial<MediaLibraryFile> = {}): MediaLibraryFile {
  return {
    key: `1700000000-ab12cd34-${name}`,
    url: `/api/media/1700000000-ab12cd34-${name}`,
    name,
    displayName: null,
    filename: name,
    mimeType: "image/png",
    type: "image",
    sizeBytes: 2048,
    uploadedBy: "",
    createdAt: 1700000000,
    folderId: null,
    folderPath: [],
    usageCount: null,
    ...overrides,
  }
}

const listing = (items: MediaLibraryFile[]) => ({ items, nextCursor: null, unused: null })
const FIVE_MIB = 5 * 1024 * 1024

function renderPicker(props: Partial<MediaPickerProps> = {}) {
  const onPick = vi.fn<(urls: readonly string[]) => void>()
  const onOpenChange = vi.fn<(open: boolean) => void>()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MediaPickerDialog
          open
          onOpenChange={onOpenChange}
          selection="single"
          accept="image"
          maxSize={FIVE_MIB}
          maxFiles={1}
          onPick={onPick}
          {...props}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return { onPick, onOpenChange, queryClient }
}

const chooseButton = (name: RegExp | string = "Choose") => screen.getByRole("button", { name })

describe("MediaPickerDialog", () => {
  const photo = file("photo.png")
  const logo = file("logo.png", { folderId: "folder-a", folderPath: [{ id: "folder-a", name: "Brand" }] })
  const banner = file("banner.png", { folderId: "folder-b", folderPath: [{ id: "folder-b", name: "Press" }] })

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    granted.permissions = new Set(["media:read"])
    vi.mocked(fetchMediaFolders).mockResolvedValue([])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([photo]))
    vi.mocked(lookupMediaFiles).mockImplementation(async (keys) => {
      const known = [photo, logo, banner]
      return {
        files: keys.flatMap((key) => known.filter((candidate) => candidate.key === key)),
        missingKeys: keys.filter((key) => !known.some((candidate) => candidate.key === key)),
      }
    })
  })

  it("keeps Choose disabled until a file is picked", async () => {
    renderPicker()

    await screen.findByRole("button", { name: "photo.png" })

    expect(chooseButton()).toBeDisabled()
  })

  it("single: Choose looks the file up, calls onPick with its URL and closes", async () => {
    const { onPick, onOpenChange } = renderPicker()
    fireEvent.click(await screen.findByRole("button", { name: "photo.png" }))

    fireEvent.click(chooseButton())

    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1))
    expect(lookupMediaFiles).toHaveBeenCalledWith([photo.key])
    expect(onPick).toHaveBeenCalledWith([photo.url])
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("multiple: returns files picked in two folders in the order they were picked", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([logo, banner]))
    const { onPick } = renderPicker({ selection: "multiple", maxFiles: 5 })
    fireEvent.click(await screen.findByRole("button", { name: "banner.png" }))
    fireEvent.click(screen.getByRole("button", { name: "logo.png" }))

    fireEvent.click(chooseButton("Add 2 files"))

    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1))
    expect(lookupMediaFiles).toHaveBeenCalledWith([banner.key, logo.key])
    expect(onPick).toHaveBeenCalledWith([banner.url, logo.url])
  })

  it("removes a file reported missing, shows the gone toast, keeps the dialog open and does not call onPick", async () => {
    const vanished = file("vanished.png")
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([photo, vanished]))
    const { onPick, onOpenChange } = renderPicker({ selection: "multiple", maxFiles: 5 })
    fireEvent.click(await screen.findByRole("button", { name: "photo.png" }))
    fireEvent.click(screen.getByRole("button", { name: "vanished.png" }))

    fireEvent.click(chooseButton("Add 2 files"))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("1 file no longer exists and was removed from the selection"))
    expect(screen.getByText("1 file selected")).toBeInTheDocument()
    expect(onPick).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it("disables Add with the tooMany reason when more than maxFiles are picked", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([logo, banner]))
    renderPicker({ selection: "multiple", maxFiles: 1 })

    fireEvent.click(await screen.findByRole("button", { name: "logo.png" }))
    fireEvent.click(screen.getByRole("button", { name: "banner.png" }))

    expect(chooseButton("Add 2 files")).toBeDisabled()
    expect(screen.getByText("This field can take 1 more file")).toBeInTheDocument()
  })

  it("offers no upload button and no drop zone without media:upload", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([]))
    renderPicker()

    await screen.findByText("Nothing this field accepts here")

    expect(screen.queryByRole("button", { name: "Upload" })).not.toBeInTheDocument()
    expect(document.querySelector('input[type="file"]')).toBeNull()
  })

  it("picks a file once its upload is confirmed, replacing the pick in single mode", async () => {
    granted.permissions = new Set(["media:read", "media:upload"])
    vi.mocked(uploadMediaFile).mockResolvedValue({ key: "1700000001-ee11ff22-fresh.png", url: "/api/media/fresh.png" } as UploadedMedia)
    renderPicker()
    fireEvent.click(await screen.findByRole("button", { name: "photo.png" }))
    const input = document.querySelector('input[type="file"]')!
    const upload = new File([new Uint8Array(4)], "fresh.png", { type: "image/png" })

    fireEvent.change(input, { target: { files: [upload] } })

    await waitFor(() => expect(chooseButton()).toBeEnabled())
    expect(screen.getByText("1 file selected")).toBeInTheDocument()
    fireEvent.click(chooseButton())
    await waitFor(() => expect(lookupMediaFiles).toHaveBeenCalledWith(["1700000001-ee11ff22-fresh.png"]))
  })

  it("disables Choose while an upload is in flight", async () => {
    granted.permissions = new Set(["media:read", "media:upload"])
    vi.mocked(uploadMediaFile).mockReturnValue(new Promise<UploadedMedia>(() => undefined))
    renderPicker()
    fireEvent.click(await screen.findByRole("button", { name: "photo.png" }))
    const input = document.querySelector('input[type="file"]')!
    const upload = new File([new Uint8Array(4)], "slow.png", { type: "image/png" })

    act(() => {
      fireEvent.change(input, { target: { files: [upload] } })
    })

    await waitFor(() => expect(chooseButton()).toBeDisabled())
    expect(screen.getByText("Wait for the uploads to finish")).toBeInTheDocument()
  })

  it("describes the constraint as Images up to 5.0 MB for an image field", async () => {
    renderPicker()

    await screen.findByRole("button", { name: "photo.png" })

    expect(screen.getByText("Images up to 5.0 MB")).toBeInTheDocument()
  })
})
