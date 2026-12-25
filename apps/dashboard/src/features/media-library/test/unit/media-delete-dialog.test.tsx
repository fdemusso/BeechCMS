// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter } from "react-router-dom"
import type { MediaLibraryFile, MediaUsageReport } from "@beechcms/core"

vi.mock("../../api/media-library.api", () => ({ deleteMediaFiles: vi.fn() }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: "en" },
  }),
}))

import { ApiError, type ApiErrorBody } from "@/lib/http/api-error"
import { deleteMediaFiles } from "../../api/media-library.api"
import { MediaDeleteDialog } from "../../components/media-delete-dialog"

const FIRST_TOKEN = "a".repeat(64)
const SECOND_TOKEN = "c".repeat(64)

function file(name: string): MediaLibraryFile {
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
  }
}

const refusal = (status: number, body: object) => new ApiError(status, body as ApiErrorBody)

function inUseReport(target: MediaLibraryFile, title: string): MediaUsageReport {
  return {
    key: target.key,
    total: 1,
    hiddenCount: 0,
    sources: [{ kind: "entry", seedSlug: "posts", seedLabel: "Posts", entryId: "e1", title, fields: [{ alias: "cover", label: "Cover" }], state: "live" }],
  }
}

function inUseRefusal(files: MediaLibraryFile[], usageToken: string) {
  return refusal(409, { error: "media_file_in_use", usageToken, files: files.map((entry) => inUseReport(entry, `Entry of ${entry.name}`)) })
}

function renderDialog(files: MediaLibraryFile[]) {
  const onOpenChange = vi.fn<(open: boolean) => void>()
  const onDeleted = vi.fn()
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <MediaDeleteDialog files={files} open onOpenChange={onOpenChange} onDeleted={onDeleted} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { onOpenChange, onDeleted }
}

describe("MediaDeleteDialog", () => {
  let first: MediaLibraryFile
  let second: MediaLibraryFile

  beforeEach(() => {
    vi.clearAllMocks()
    first = file("a.png")
    second = file("b.png")
  })

  it("sends the keys with a null token on confirm, then reports the deleted keys and closes on a 200", async () => {
    vi.mocked(deleteMediaFiles).mockResolvedValueOnce({ deleted: [first.key, second.key], failed: [], totalBytes: 4096, fileCount: 2 })
    const { onDeleted, onOpenChange } = renderDialog([first, second])

    fireEvent.click(screen.getByRole("button", { name: "common.action.delete" }))

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith({ deleted: [first.key, second.key], failedKeys: [] }))
    expect(deleteMediaFiles).toHaveBeenCalledWith([first.key, second.key], null)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("a 409 lists each refused file's sources and the consequence", async () => {
    vi.mocked(deleteMediaFiles).mockRejectedValueOnce(inUseRefusal([first, second], FIRST_TOKEN))
    renderDialog([first, second])

    fireEvent.click(screen.getByRole("button", { name: "common.action.delete" }))

    expect(await screen.findByText(/^mediaLibrary\.delete\.consequence.*"count":2/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Entry of a.png" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Entry of b.png" })).toBeInTheDocument()
  })

  it("Delete anyway after a 409 sends the refusal's token", async () => {
    vi.mocked(deleteMediaFiles)
      .mockRejectedValueOnce(inUseRefusal([first, second], FIRST_TOKEN))
      .mockResolvedValueOnce({ deleted: [first.key, second.key], failed: [], totalBytes: 4096, fileCount: 2 })
    const { onDeleted } = renderDialog([first, second])
    fireEvent.click(screen.getByRole("button", { name: "common.action.delete" }))
    const anyway = await screen.findByRole("button", { name: "mediaLibrary.delete.anyway" })

    fireEvent.click(anyway)

    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
    expect(deleteMediaFiles).toHaveBeenLastCalledWith([first.key, second.key], FIRST_TOKEN)
  })

  it("a second 409 after a token shows usageChanged and the next Delete anyway sends the new token", async () => {
    vi.mocked(deleteMediaFiles)
      .mockRejectedValueOnce(inUseRefusal([first], FIRST_TOKEN))
      .mockRejectedValueOnce(inUseRefusal([first], SECOND_TOKEN))
      .mockResolvedValueOnce({ deleted: [first.key], failed: [], totalBytes: 2048, fileCount: 1 })
    renderDialog([first])
    fireEvent.click(screen.getByRole("button", { name: "common.action.delete" }))
    fireEvent.click(await screen.findByRole("button", { name: "mediaLibrary.delete.anyway" }))

    await screen.findByText("mediaLibrary.delete.usageChanged")

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.delete.anyway" }))
    await waitFor(() => expect(deleteMediaFiles).toHaveBeenCalledTimes(3))
    expect(vi.mocked(deleteMediaFiles).mock.calls.map(([, token]) => token)).toEqual([null, FIRST_TOKEN, SECOND_TOKEN])
  })

  it("a 403 names the refused files and offers no destructive action", async () => {
    vi.mocked(deleteMediaFiles).mockRejectedValueOnce(refusal(403, { error: "media_delete_forbidden", keys: [second.key] }))
    renderDialog([first, second])

    fireEvent.click(screen.getByRole("button", { name: "common.action.delete" }))

    expect(await screen.findByText("mediaLibrary.delete.forbidden")).toBeInTheDocument()
    expect(screen.getByText("b.png")).toBeInTheDocument()
    expect(screen.queryByText("a.png")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "common.action.delete" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.delete.anyway" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "common.action.close" })).toBeInTheDocument()
  })

  it("a 503 shows delete.unavailable and Retry re-sends the same request", async () => {
    vi.mocked(deleteMediaFiles)
      .mockRejectedValueOnce(refusal(503, { error: "media_usage_unavailable" }))
      .mockResolvedValueOnce({ deleted: [first.key], failed: [], totalBytes: 2048, fileCount: 1 })
    const { onDeleted } = renderDialog([first])
    fireEvent.click(screen.getByRole("button", { name: "common.action.delete" }))
    await screen.findByText("mediaLibrary.delete.unavailable")

    fireEvent.click(screen.getByRole("button", { name: "common.retry" }))

    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
    expect(vi.mocked(deleteMediaFiles).mock.calls).toEqual([[[first.key], null], [[first.key], null]])
  })

  it("a 200 with a storage failure and a not_tracked failure passes only the storage key as failedKeys", async () => {
    vi.mocked(deleteMediaFiles).mockResolvedValueOnce({
      deleted: [],
      failed: [{ key: first.key, reason: "storage" }, { key: second.key, reason: "not_tracked" }],
      totalBytes: 0,
      fileCount: 0,
    })
    const { onDeleted } = renderDialog([first, second])

    fireEvent.click(screen.getByRole("button", { name: "common.action.delete" }))

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith({ deleted: [], failedKeys: [first.key] }))
  })

  it("disables the destructive button while the request is pending", async () => {
    vi.mocked(deleteMediaFiles).mockReturnValueOnce(new Promise(() => {}))
    renderDialog([first])
    const confirm = screen.getByRole("button", { name: "common.action.delete" })

    fireEvent.click(confirm)

    await waitFor(() => expect(confirm).toBeDisabled())
    expect(screen.getByRole("button", { name: "common.action.cancel" })).toBeDisabled()
  })
})
