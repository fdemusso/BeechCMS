// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MEDIA_LIBRARY_ALL_FOLDERS, MEDIA_LIBRARY_ERRORS, type MediaLibraryFile } from "@beechcms/core"
import { ApiError } from "@/lib/http/api-error"
import { MediaGalleryWidget } from "../../components/widgets/media-gallery-widget"

const mocked = vi.hoisted(() => ({
  listFiles: vi.fn(),
  deleteFiles: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  permissions: new Set<string>(),
}))

vi.mock("@/lib/rpc", () => ({
  rpc: { api: { "media-library": { files: { $get: mocked.listFiles, delete: { $post: mocked.deleteFiles } } } } },
}))
vi.mock("@/features/shared", () => ({
  usePermissions: () => ({ canGlobally: (permission: string) => mocked.permissions.has(permission) }),
}))
vi.mock("sonner", () => ({ toast: { success: mocked.toastSuccess, error: mocked.toastError } }))

const unusedFile: MediaLibraryFile = {
  key: "1700000000000-orphan photo.jpg",
  url: "https://cdn.example.test/api/media/1700000000000-orphan%20photo.jpg",
  name: "Orphan photo",
  displayName: "Orphan photo",
  filename: "orphan photo.jpg",
  mimeType: "image/jpeg",
  type: "image",
  sizeBytes: 2048,
  uploadedBy: "",
  createdAt: 1700000000,
  folderId: null,
  folderPath: [],
  usageCount: 0,
}

function listResponse(items: MediaLibraryFile[]) {
  return { json: async () => ({ items, nextCursor: null, unused: null }) }
}

function deleteResponse(deleted: string[], failed: Array<{ key: string; reason: string }> = []) {
  return { json: async () => ({ deleted, failed, totalBytes: 0, fileCount: 0 }) }
}

function renderWidget(variant: "grid" | "unused") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MediaGalleryWidget variant={variant} />
    </QueryClientProvider>
  )
}

async function confirmDeleteOf(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole("img", { name: unusedFile.name })
  await user.click(screen.getByRole("button", { name: "Delete" }))
  await user.click(await screen.findByRole("button", { name: "Confirm" }))
}

describe("MediaGalleryWidget", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.permissions = new Set(["media:delete"])
    mocked.listFiles.mockResolvedValue(listResponse([unusedFile]))
    mocked.deleteFiles.mockResolvedValue(deleteResponse([unusedFile.key]))
  })

  it("All requests folder=all newest first, twelve at a time, and shows each file by name", async () => {
    renderWidget("grid")

    const image = await screen.findByRole("img", { name: unusedFile.name })

    expect(image).toHaveAttribute("src", unusedFile.url)
    expect(mocked.listFiles).toHaveBeenCalledWith({
      query: { folder: MEDIA_LIBRARY_ALL_FOLDERS, sort: "date", order: "desc", limit: "12" },
    })
  })

  it("Unused requests unused=true and needs no seedSlug", async () => {
    renderWidget("unused")

    await screen.findByRole("img", { name: unusedFile.name })

    expect(mocked.listFiles).toHaveBeenCalledWith({
      query: { unused: "true", sort: "date", order: "desc", limit: "12" },
    })
  })

  it("offers no delete without media:delete or media:delete_any", async () => {
    mocked.permissions = new Set(["media:read"])

    renderWidget("unused")
    await screen.findByRole("img", { name: unusedFile.name })

    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument()
  })

  it("deletes only after confirmation, posting the key with confirmUsage null", async () => {
    const user = userEvent.setup()
    renderWidget("unused")
    await screen.findByRole("img", { name: unusedFile.name })

    await user.click(screen.getByRole("button", { name: "Delete" }))

    expect(mocked.deleteFiles).not.toHaveBeenCalled()
    await user.click(await screen.findByRole("button", { name: "Confirm" }))
    await waitFor(() => expect(mocked.deleteFiles).toHaveBeenCalledWith({ json: { keys: [unusedFile.key], confirmUsage: null } }))
    await waitFor(() => expect(mocked.toastSuccess).toHaveBeenCalledWith("Orphan photo deleted"))
  })

  it("reports a file that became used without deleting it and refreshes the list", async () => {
    const user = userEvent.setup()
    mocked.deleteFiles.mockRejectedValue(new ApiError(409, { error: MEDIA_LIBRARY_ERRORS.FILE_IN_USE }))
    renderWidget("unused")

    await confirmDeleteOf(user)

    await waitFor(() => expect(mocked.toastError).toHaveBeenCalledWith("Orphan photo is in use now and was not deleted."))
    await waitFor(() => expect(mocked.listFiles).toHaveBeenCalledTimes(2))
    expect(mocked.deleteFiles).toHaveBeenCalledTimes(1)
  })

  it("reports a storage failure listed in failed", async () => {
    const user = userEvent.setup()
    mocked.deleteFiles.mockResolvedValue(deleteResponse([], [{ key: unusedFile.key, reason: "storage" }]))
    renderWidget("unused")

    await confirmDeleteOf(user)

    await waitFor(() => expect(mocked.toastError).toHaveBeenCalledWith("Could not delete the file. Try again."))
    expect(mocked.toastSuccess).not.toHaveBeenCalled()
  })
})
