// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

vi.mock("../../api/media-library.api", () => ({
  createMediaFolder: vi.fn(),
  updateMediaFolder: vi.fn(),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { ApiError } from "@/lib/http/api-error"
import { createMediaFolder } from "../../api/media-library.api"
import { MediaFolderDialog } from "../../components/media-folder-dialog"

const PARENT_ID = "11111111-1111-4111-8111-111111111111"

function renderCreateDialog() {
  const onOpenChange = vi.fn<(open: boolean) => void>()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MediaFolderDialog mode="create" parentId={PARENT_ID} open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  )
  return { onOpenChange }
}

function submitName(name: string) {
  fireEvent.change(screen.getByLabelText("mediaLibrary.dialogs.folderName"), { target: { value: name } })
  fireEvent.click(screen.getByRole("button", { name: "common.create" }))
}

describe("MediaFolderDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows the invalid-name error for a name with a slash and sends nothing", async () => {
    renderCreateDialog()

    submitName("a/b")

    expect(await screen.findByText("mediaLibrary.errors.nameInvalid")).toBeInTheDocument()
    expect(createMediaFolder).not.toHaveBeenCalled()
  })

  it("shows the name-taken field error on a 409 media_folder_name_taken and keeps the dialog open", async () => {
    vi.mocked(createMediaFolder).mockRejectedValue(new ApiError(409, { error: "media_folder_name_taken" }))
    const { onOpenChange } = renderCreateDialog()

    submitName("Press")

    expect(await screen.findByText("mediaLibrary.errors.nameTaken")).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it("sends { name, parentId } on a successful create and closes", async () => {
    vi.mocked(createMediaFolder).mockResolvedValue({
      id: "22222222-2222-4222-8222-222222222222",
      name: "Press",
      parentId: PARENT_ID,
      fileCount: 0,
      createdAt: 1700000000,
      updatedAt: 1700000000,
    })
    const { onOpenChange } = renderCreateDialog()

    submitName("  Press  ")

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(createMediaFolder).toHaveBeenCalledWith({ name: "Press", parentId: PARENT_ID })
  })
})
