// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { MediaLibraryFile } from "@beechcms/core"

vi.mock("../../api/media-library.api", () => ({ renameMediaFile: vi.fn() }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { renameMediaFile } from "../../api/media-library.api"
import { MediaRenameFileDialog } from "../../components/media-rename-file-dialog"

const HOLIDAY_FILE: MediaLibraryFile = {
  key: "1700000000-ab12cd34-photo.png",
  url: "/api/media/1700000000-ab12cd34-photo.png",
  name: "Holiday",
  displayName: "Holiday",
  filename: "photo.png",
  mimeType: "image/png",
  type: "image",
  sizeBytes: 2048,
  uploadedBy: "",
  createdAt: 1700000000,
  folderId: null,
  folderPath: [],
  usageCount: null,
}

function renderDialog() {
  const onOpenChange = vi.fn<(open: boolean) => void>()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MediaRenameFileDialog file={HOLIDAY_FILE} open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  )
  return { onOpenChange }
}

describe("MediaRenameFileDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("sends displayName null when the saved name equals the original filename", async () => {
    vi.mocked(renameMediaFile).mockResolvedValue({ ...HOLIDAY_FILE, name: "photo.png", displayName: null })
    const { onOpenChange } = renderDialog()
    fireEvent.change(screen.getByLabelText("mediaLibrary.dialogs.renameFile.name"), { target: { value: "photo.png" } })

    fireEvent.click(screen.getByRole("button", { name: "common.action.save" }))

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(renameMediaFile).toHaveBeenCalledWith(HOLIDAY_FILE.key, null)
  })

  it("closes without a request when the name is unchanged", async () => {
    const { onOpenChange } = renderDialog()

    fireEvent.click(screen.getByRole("button", { name: "common.action.save" }))

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(renameMediaFile).not.toHaveBeenCalled()
  })
})
