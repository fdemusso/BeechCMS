// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { MediaFolder } from "@beechcms/core"

vi.mock("../../api/media-library.api", () => ({
  fetchMediaFolders: vi.fn(),
  moveMediaFiles: vi.fn(),
  updateMediaFolder: vi.fn(),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { ApiError } from "@/lib/http/api-error"
import { fetchMediaFolders, moveMediaFiles, updateMediaFolder } from "../../api/media-library.api"
import { MediaMoveDialog, type MediaMoveDialogProps } from "../../components/media-move-dialog"

const PRESS_ID = "11111111-1111-4111-8111-111111111111"
const LOGOS_ID = "22222222-2222-4222-8222-222222222222"
const ARCHIVE_ID = "33333333-3333-4333-8333-333333333333"
const FILE_KEY = "1700000000-ab12cd34-photo.png"

function folder(id: string, name: string, parentId: string | null): MediaFolder {
  return { id, name, parentId, fileCount: 0, createdAt: 1700000000, updatedAt: 1700000000 }
}

const PRESS = folder(PRESS_ID, "Press", null)

function renderDialog(target: MediaMoveDialogProps["target"], extra: Partial<MediaMoveDialogProps> = {}) {
  const onOpenChange = vi.fn<(open: boolean) => void>()
  const onMoved = vi.fn<() => void>()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MediaMoveDialog target={target} open onOpenChange={onOpenChange} onMoved={onMoved} {...extra} />
    </QueryClientProvider>,
  )
  return { onOpenChange, onMoved }
}

describe("MediaMoveDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fetchMediaFolders).mockResolvedValue([PRESS, folder(LOGOS_ID, "Logos", PRESS_ID), folder(ARCHIVE_ID, "Archive", null)])
  })

  it("disables the moved folder and its descendants and leaves its siblings choosable", async () => {
    renderDialog({ kind: "folder", folder: PRESS })
    fireEvent.click(await screen.findByRole("button", { name: "mediaLibrary.tree.expand" }))

    const press = await screen.findByRole("button", { name: "Press" })
    const logos = await screen.findByRole("button", { name: "Logos" })
    const archive = await screen.findByRole("button", { name: "Archive" })

    expect(press).toHaveAttribute("aria-disabled", "true")
    expect(logos).toHaveAttribute("aria-disabled", "true")
    expect(archive).not.toHaveAttribute("aria-disabled")
  })

  it("offers no All files entry in the destination tree", async () => {
    renderDialog({ kind: "files", keys: [FILE_KEY] })

    await screen.findByRole("button", { name: "mediaLibrary.tree.root" })

    expect(screen.queryByRole("button", { name: "mediaLibrary.tree.allFiles" })).not.toBeInTheDocument()
  })

  it("shows the cycle error in the dialog on a 422 media_folder_cycle", async () => {
    vi.mocked(updateMediaFolder).mockRejectedValue(new ApiError(422, { error: "media_folder_cycle" }))
    renderDialog({ kind: "folder", folder: PRESS })
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }))

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.dialogs.move.submit" }))

    expect(await screen.findByText("mediaLibrary.errors.cycle")).toBeInTheDocument()
    expect(updateMediaFolder).toHaveBeenCalledWith(PRESS_ID, { parentId: ARCHIVE_ID })
  })

  it("sends folderId null when files move to the root and calls onMoved", async () => {
    vi.mocked(moveMediaFiles).mockResolvedValue({ moved: 1 })
    const { onMoved } = renderDialog({ kind: "files", keys: [FILE_KEY] }, { startFolderId: PRESS_ID })
    fireEvent.click(await screen.findByRole("button", { name: "mediaLibrary.tree.root" }))

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.dialogs.move.submit" }))

    await waitFor(() => expect(onMoved).toHaveBeenCalledTimes(1))
    expect(moveMediaFiles).toHaveBeenCalledWith([FILE_KEY], null)
  })
})
