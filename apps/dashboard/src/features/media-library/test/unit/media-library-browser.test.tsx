// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { MediaFolder, MediaLibraryFile } from "@beechcms/core"

const granted = vi.hoisted(() => ({ permissions: new Set<string>() }))
const VIEWER_ID = "99999999-9999-4999-8999-999999999999"
const OTHER_USER_ID = "88888888-8888-4888-8888-888888888888"

vi.mock("../../api/media-library.api", () => ({
  fetchMediaFiles: vi.fn(),
  fetchMediaFolders: vi.fn(),
  createMediaFolder: vi.fn(),
  updateMediaFolder: vi.fn(),
  deleteMediaFolder: vi.fn(),
  renameMediaFile: vi.fn(),
  moveMediaFiles: vi.fn(),
  fetchMediaFileUsage: vi.fn(),
  deleteMediaFiles: vi.fn(),
}))
vi.mock("@/features/shared", () => ({
  usePermissions: () => ({ canGlobally: (permission: string) => granted.permissions.has(permission) }),
  useMe: () => ({ data: { id: VIEWER_ID } }),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    // The unused summary is the one string whose interpolated count and size are asserted.
    t: (key: string, options?: Record<string, unknown>) =>
      key === "mediaLibrary.unused.summary" ? `${key} ${JSON.stringify(options)}` : key,
    i18n: { language: "en" },
  }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { TooltipProvider } from "@/components/ui/tooltip"
import { ApiError } from "@/lib/http/api-error"
import { deleteMediaFiles, fetchMediaFileUsage, fetchMediaFiles, fetchMediaFolders, moveMediaFiles } from "../../api/media-library.api"
import { MediaLibraryBrowser, type MediaLibraryBrowserProps, type MediaLibraryPickMode } from "../../components/media-library-browser"
import { MEDIA_KEYS_DRAG_TYPE } from "../../lib/media-file-display"
import { DEFAULT_MEDIA_LIBRARY_LOCATION, type MediaLibraryLocation } from "../../lib/media-library-location"

const PRESS_ID = "11111111-1111-4111-8111-111111111111"
const LOGOS_ID = "22222222-2222-4222-8222-222222222222"

function folder(id: string, name: string, parentId: string | null, fileCount = 0): MediaFolder {
  return { id, name, parentId, fileCount, createdAt: 1700000000, updatedAt: 1700000000 }
}

function file(name: string, overrides: Partial<MediaLibraryFile> = {}): MediaLibraryFile {
  const mimeType = overrides.mimeType ?? "image/png"
  return {
    key: `1700000000-ab12cd34-${name}`,
    url: `/api/media/1700000000-ab12cd34-${name}`,
    name,
    displayName: null,
    filename: name,
    mimeType,
    type: mimeType === "application/pdf" ? "document" : "image",
    sizeBytes: 2048,
    uploadedBy: "",
    createdAt: 1700000000,
    folderId: null,
    folderPath: [],
    usageCount: null,
    ...overrides,
  }
}

function listing(items: MediaLibraryFile[]) {
  return { items, nextCursor: null, unused: null }
}

const ALL_FILES_LOCATION: MediaLibraryLocation = { ...DEFAULT_MEDIA_LIBRARY_LOCATION, allFolders: true }

const IMAGE_CONSTRAINT = { accept: "image", maxBytes: 5 * 1024 * 1024 } as const

function pickMode(overrides: Partial<MediaLibraryPickMode> = {}): MediaLibraryPickMode {
  return { selection: "single", constraint: IMAGE_CONSTRAINT, picked: [], onPickedChange: vi.fn(), ...overrides }
}

function renderBrowser(props: Partial<MediaLibraryBrowserProps> = {}) {
  const onLocationChange = vi.fn<(next: MediaLibraryLocation) => void>()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MediaLibraryBrowser location={DEFAULT_MEDIA_LIBRARY_LOCATION} onLocationChange={onLocationChange} {...props} />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return { onLocationChange }
}

describe("MediaLibraryBrowser", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    granted.permissions = new Set(["media:read"])
    vi.mocked(fetchMediaFolders).mockResolvedValue([])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([]))
    vi.mocked(moveMediaFiles).mockResolvedValue({ moved: 2 })
    vi.mocked(fetchMediaFileUsage).mockResolvedValue({ key: "any", total: 0, sources: [], hiddenCount: 0 })
  })

  it("shows a thumbnail image for a PNG and the type icon, with no image, for a PDF", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png"), file("brief.pdf", { mimeType: "application/pdf" })]))

    const { onLocationChange } = renderBrowser()

    await screen.findByRole("button", { name: "photo.png" })
    const images = document.querySelectorAll("img")
    expect(images).toHaveLength(1)
    expect(images[0].getAttribute("src")).toBe("/api/media/1700000000-ab12cd34-photo.png?preset=thumbnail")
    expect(onLocationChange).not.toHaveBeenCalled()
  })

  it("switches to a table and stores list when the list view is chosen", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))
    renderBrowser()
    await screen.findByRole("button", { name: "photo.png" })

    fireEvent.click(screen.getByRole("radio", { name: "mediaLibrary.toolbar.view.list" }))

    expect(await screen.findByRole("table")).toBeInTheDocument()
    expect(localStorage.getItem("beech_media_library_view")).toBe("list")
  })

  describe("in the list view", () => {
    beforeEach(() => {
      localStorage.setItem("beech_media_library_view", "list")
    })

    it("moves a file dragged onto a folder row to that folder", async () => {
      granted.permissions = new Set(["media:read", "media:organize"])
      vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null, 3)])
      vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png")]))
      renderBrowser()
      const fileRow = (await screen.findByRole("button", { name: "a.png" })).closest("tr") as HTMLElement
      const folderRow = within(screen.getByRole("table")).getByRole("button", { name: /Press/ }).closest("tr") as HTMLElement
      const dragged = new Map<string, string>()
      const dataTransfer = {
        types: [MEDIA_KEYS_DRAG_TYPE, "Files"],
        effectAllowed: "",
        dropEffect: "",
        setData: (type: string, value: string) => dragged.set(type, value),
        getData: (type: string) => dragged.get(type) ?? "",
      }

      fireEvent.dragStart(fileRow, { dataTransfer })
      fireEvent.drop(folderRow, { dataTransfer })

      await waitFor(() => expect(moveMediaFiles).toHaveBeenCalledWith([expect.stringContaining("a.png")], PRESS_ID))
    })

    it("opens the row actions on right-click and selects a file when its row is clicked", async () => {
      granted.permissions = new Set(["media:read", "media:organize"])
      vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png")]))
      renderBrowser()
      const fileRow = (await screen.findByRole("button", { name: "a.png" })).closest("tr") as HTMLElement

      fireEvent.click(fileRow)
      await waitFor(() => expect(screen.getAllByRole("checkbox", { checked: true }).length).toBeGreaterThan(0))
      fireEvent.contextMenu(within(fileRow).getByText("mediaLibrary.toolbar.type.image"))

      expect(await screen.findByRole("menuitem", { name: "mediaLibrary.actions.rename" })).toBeInTheDocument()
    })
  })

  it("lists child folders with their file count before the files when not filtered", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null, 3)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))

    renderBrowser()

    const count = await screen.findByText("mediaLibrary.folder.fileCount")
    const link = await screen.findByRole("button", { name: "photo.png" })
    expect(count.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it("hides the folder entries while a search is active", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null, 3)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))

    renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, search: "photo" } })

    await screen.findByRole("button", { name: "photo.png" })
    expect(screen.queryByText("mediaLibrary.folder.fileCount")).not.toBeInTheDocument()
  })

  it("shows each file's folder path while searching and opens that folder when the path is activated", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null), folder(LOGOS_ID, "Logos", PRESS_ID)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(
      listing([
        file("logo.png", {
          folderId: LOGOS_ID,
          folderPath: [
            { id: PRESS_ID, name: "Press" },
            { id: LOGOS_ID, name: "Logos" },
          ],
        }),
      ]),
    )
    const { onLocationChange } = renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, search: "logo" } })

    fireEvent.click(await screen.findByRole("button", { name: "Press / Logos" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ folderId: LOGOS_ID }))
  })

  it("shows the empty-library state with an upload button only when onUploadFiles is given", async () => {
    const withoutUpload = renderBrowser()
    await screen.findByText("mediaLibrary.empty.library.title")
    expect(screen.queryByRole("button", { name: "mediaLibrary.upload.button" })).not.toBeInTheDocument()
    expect(withoutUpload.onLocationChange).not.toHaveBeenCalled()
  })

  it("offers the upload button in the empty-library state when onUploadFiles is given", async () => {
    renderBrowser({ onUploadFiles: vi.fn() })

    await screen.findByText("mediaLibrary.empty.library.title")

    // The toolbar's primary action and the empty state's own call to action.
    expect(screen.getAllByRole("button", { name: "mediaLibrary.upload.button" })).toHaveLength(2)
  })

  it("narrows the listing to a type when its tab is chosen", async () => {
    const { onLocationChange } = renderBrowser()

    fireEvent.click(await screen.findByRole("tab", { name: "mediaLibrary.toolbar.type.image" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ type: "image" }))
  })

  it("turns the Unused filter on from its toolbar button", async () => {
    const { onLocationChange } = renderBrowser()

    fireEvent.click(await screen.findByRole("button", { name: "mediaLibrary.toolbar.unused" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ unused: true }))
  })

  it("shows the no-results state and resets search and type with Clear search and filters", async () => {
    const { onLocationChange } = renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, search: "zzz", type: "image" } })
    await screen.findByText("mediaLibrary.empty.results.title")

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.empty.results.clear" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ search: "", type: null }))
  })

  it("shows the folder-gone state on a 404 media_folder_not_found and its action navigates to the root", async () => {
    vi.mocked(fetchMediaFiles).mockRejectedValue(new ApiError(404, { error: "media_folder_not_found" }))
    const { onLocationChange } = renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, folderId: PRESS_ID } })
    await screen.findByText("mediaLibrary.error.folderGone.title")

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.error.folderGone.action" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ folderId: null }))
  })

  it("shows the error state on a 500 and Retry requests the files again", async () => {
    vi.mocked(fetchMediaFiles).mockRejectedValue(new ApiError(500, null))
    renderBrowser()
    // The files query keeps its one retry for a 500, so the error state arrives after the retry delay.
    await screen.findByText("mediaLibrary.error.files", undefined, { timeout: 4000 })
    const requestsBeforeRetry = vi.mocked(fetchMediaFiles).mock.calls.length

    fireEvent.click(screen.getByRole("button", { name: "common.retry" }))

    await waitFor(() => expect(fetchMediaFiles).toHaveBeenCalledTimes(requestsBeforeRetry + 1))
  })

  it("offers no item menu, New folder, Move to… or drag source without media:organize", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))
    renderBrowser()
    const link = await screen.findByRole("button", { name: "photo.png" })
    fireEvent.click(screen.getByRole("checkbox", { name: "mediaLibrary.file.select" }))

    expect(screen.queryByRole("button", { name: "common.action.moreActions" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.toolbar.newFolder" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.actions.moveTo" })).not.toBeInTheDocument()
    expect(link.closest("[draggable]")?.getAttribute("draggable")).toBe("false")
  })

  it("disables Delete on a folder entry that holds no files but has a subfolder", async () => {
    granted.permissions = new Set(["media:read", "media:organize"])
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null, 0), folder(LOGOS_ID, "Logos", PRESS_ID, 0)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))
    renderBrowser()
    const entry = (await screen.findByRole("button", { name: /Press/ })).closest("div.group") as HTMLElement

    fireEvent.keyDown(within(entry).getByRole("button", { name: "common.action.moreActions" }), { key: "Enter" })

    const deleteItem = await screen.findByRole("menuitem", { name: "common.action.delete" })
    expect(deleteItem).toHaveAttribute("data-disabled")
  })

  it("shows the error state instead of the empty library when the folder list fails to load", async () => {
    vi.mocked(fetchMediaFolders).mockRejectedValue(new ApiError(500, {}))

    renderBrowser()

    expect(await screen.findByText("mediaLibrary.error.files")).toBeInTheDocument()
    expect(screen.queryByText("mediaLibrary.empty.library.title")).not.toBeInTheDocument()
  })

  it("selects every loaded file on Ctrl+A and clears the selection on Escape", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png"), file("b.png")]))
    renderBrowser()
    const link = await screen.findByRole("button", { name: "a.png" })

    fireEvent.keyDown(link, { key: "a", ctrlKey: true })

    await waitFor(() => expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2))
    fireEvent.keyDown(link, { key: "Escape" })
    await waitFor(() => expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0))
  })

  it("selects the range between two files on Shift-click", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png"), file("b.png"), file("c.png")]))
    renderBrowser()
    await screen.findByRole("button", { name: "a.png" })
    const [first, , last] = screen.getAllByRole("checkbox")

    fireEvent.click(first)
    fireEvent.click(last, { shiftKey: true })

    await waitFor(() => expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3))
  })

  it("disables Move to… with 51 files selected", async () => {
    granted.permissions = new Set(["media:read", "media:organize"])
    vi.mocked(fetchMediaFiles).mockResolvedValue(
      listing(Array.from({ length: 51 }, (_unused, index) => file(`photo-${String(index).padStart(2, "0")}.png`))),
    )
    renderBrowser()
    const link = await screen.findByRole("button", { name: "photo-00.png" })

    fireEvent.keyDown(link, { key: "a", ctrlKey: true })

    expect(await screen.findByRole("button", { name: "mediaLibrary.actions.moveTo" })).toBeDisabled()
  })

  it("moves every selected key to the folder a selected, dragged file is dropped on", async () => {
    granted.permissions = new Set(["media:read", "media:organize"])
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null)])
    const files = [file("a.png"), file("b.png")]
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing(files))
    renderBrowser()
    const link = await screen.findByRole("button", { name: "a.png" })
    fireEvent.keyDown(link, { key: "a", ctrlKey: true })
    await waitFor(() => expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2))
    const dragged = new Map<string, string>()
    const dataTransfer = {
      types: [MEDIA_KEYS_DRAG_TYPE],
      effectAllowed: "",
      dropEffect: "",
      setData: (type: string, value: string) => dragged.set(type, value),
      getData: (type: string) => dragged.get(type) ?? "",
    }
    const folderTile = (await screen.findByRole("button", { name: /Press/ })).closest("div.group") as HTMLElement

    fireEvent.dragStart(link.closest("[draggable]") as HTMLElement, { dataTransfer })
    fireEvent.drop(folderTile, { dataTransfer })

    await waitFor(() => expect(moveMediaFiles).toHaveBeenCalledWith(files.map((entry) => entry.key), PRESS_ID))
  })

  it("jumps to a folder chosen in the folder picker", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null), folder(LOGOS_ID, "Logos", PRESS_ID)])
    const { onLocationChange } = renderBrowser()

    fireEvent.click(await screen.findByRole("button", { name: "mediaLibrary.nav.jump" }))
    fireEvent.click(await screen.findByRole("option", { name: /Logos/ }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ folderId: LOGOS_ID, allFolders: false }))
  })

  it("moves the dragged files to the ancestor whose breadcrumb they are dropped on", async () => {
    granted.permissions = new Set(["media:read", "media:organize"])
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null), folder(LOGOS_ID, "Logos", PRESS_ID)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png")]))
    renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, folderId: LOGOS_ID } })
    const link = await screen.findByRole("button", { name: "a.png" })
    const dragged = new Map<string, string>()
    const dataTransfer = {
      types: [MEDIA_KEYS_DRAG_TYPE],
      effectAllowed: "",
      dropEffect: "",
      setData: (type: string, value: string) => dragged.set(type, value),
      getData: (type: string) => dragged.get(type) ?? "",
    }
    const crumb = within(screen.getByRole("navigation", { name: "common.breadcrumb.label" })).getByRole("button", { name: "Press" })

    fireEvent.dragStart(link.closest("[draggable]") as HTMLElement, { dataTransfer })
    fireEvent.drop(crumb, { dataTransfer })

    await waitFor(() => expect(moveMediaFiles).toHaveBeenCalledWith([expect.stringContaining("a.png")], PRESS_ID))
  })

  it("passes dropped desktop files and the current folder to onUploadFiles", async () => {
    const onUploadFiles = vi.fn()
    const dropped = new File(["data"], "new.png", { type: "image/png" })
    renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, folderId: PRESS_ID }, onUploadFiles })
    const dropZoneChild = await screen.findByRole("tablist", { name: "mediaLibrary.toolbar.type.label" })

    fireEvent.drop(dropZoneChild, { dataTransfer: { types: ["Files"], files: [dropped] } })

    expect(onUploadFiles).toHaveBeenCalledWith([dropped], PRESS_ID)
  })

  it("opens the rename, move and delete actions on right-click over a file", async () => {
    granted.permissions = new Set(["media:read", "media:organize"])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png")]))
    renderBrowser()
    const link = await screen.findByRole("button", { name: "a.png" })

    fireEvent.contextMenu(link.closest("[draggable]") as HTMLElement)

    expect(await screen.findByRole("menuitem", { name: "mediaLibrary.actions.rename" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "mediaLibrary.actions.moveTo" })).toBeInTheDocument()
  })

  it("does not upload a library file dragged onto a folder even when the drag also carries Files", async () => {
    granted.permissions = new Set(["media:read", "media:organize"])
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png")]))
    const onUploadFiles = vi.fn()
    renderBrowser({ onUploadFiles })
    const link = await screen.findByRole("button", { name: "a.png" })
    const dragged = new Map<string, string>()
    const dataTransfer = {
      types: [MEDIA_KEYS_DRAG_TYPE, "Files"],
      files: [new File(["data"], "a.png", { type: "image/png" })],
      effectAllowed: "",
      dropEffect: "",
      setData: (type: string, value: string) => dragged.set(type, value),
      getData: (type: string) => dragged.get(type) ?? "",
    }
    const folderCard = (await screen.findAllByText("Press")).map((node) => node.closest("[draggable], div") as HTMLElement).at(-1) as HTMLElement

    fireEvent.dragStart(link.closest("[draggable]") as HTMLElement, { dataTransfer })
    fireEvent.drop(folderCard, { dataTransfer })

    await waitFor(() => expect(moveMediaFiles).toHaveBeenCalled())
    expect(onUploadFiles).not.toHaveBeenCalled()
  })

  it("opens the detail panel titled with the file name when a file name is clicked, and opens no link", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))
    renderBrowser()

    fireEvent.click(await screen.findByRole("button", { name: "photo.png" }))

    const panel = await screen.findByRole("dialog")
    expect(within(panel).getByText("photo.png")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "photo.png" })).not.toBeInTheDocument()
    await within(panel).findByText("mediaLibrary.usage.none")
  })

  it("disables Delete with a selection holding a foreign file for a viewer with media:delete only", async () => {
    granted.permissions = new Set(["media:read", "media:delete"])
    vi.mocked(fetchMediaFiles).mockResolvedValue(
      listing([file("mine.png", { uploadedBy: VIEWER_ID }), file("theirs.png", { uploadedBy: OTHER_USER_ID })]),
    )
    renderBrowser()
    const name = await screen.findByRole("button", { name: "mine.png" })

    fireEvent.keyDown(name, { key: "a", ctrlKey: true })

    const deleteButton = await screen.findByRole("button", { name: "mediaLibrary.actions.delete" })
    expect(deleteButton).toBeDisabled()
    await userEvent.hover(deleteButton.parentElement as HTMLElement)
    expect((await screen.findAllByText("mediaLibrary.delete.notYours")).length).toBeGreaterThan(0)
  })

  it("opens the delete dialog for the selection when Delete is pressed with media:delete_any", async () => {
    granted.permissions = new Set(["media:read", "media:delete_any"])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png"), file("b.png")]))
    renderBrowser()
    const name = await screen.findByRole("button", { name: "a.png" })
    fireEvent.keyDown(name, { key: "a", ctrlKey: true })
    await waitFor(() => expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2))

    fireEvent.keyDown(name, { key: "Delete" })

    expect(await screen.findByRole("alertdialog")).toBeInTheDocument()
    expect(screen.getByText("mediaLibrary.delete.titleMany")).toBeInTheDocument()
    expect(deleteMediaFiles).not.toHaveBeenCalled()
  })

  it("offers no Delete in the selection bar or the file menu without a delete permission", async () => {
    granted.permissions = new Set(["media:read", "media:organize"])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png")]))
    renderBrowser()
    const name = await screen.findByRole("button", { name: "a.png" })
    fireEvent.keyDown(name, { key: "a", ctrlKey: true })
    await screen.findByRole("button", { name: "mediaLibrary.actions.moveTo" })

    fireEvent.keyDown(screen.getByRole("button", { name: "common.action.moreActions" }), { key: "Enter" })

    await screen.findByRole("menuitem", { name: "mediaLibrary.actions.rename" })
    expect(screen.queryByRole("button", { name: "mediaLibrary.actions.delete" })).not.toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "mediaLibrary.actions.delete" })).not.toBeInTheDocument()
  })

  it("keeps only the file that failed selected after a delete where one file failed", async () => {
    granted.permissions = new Set(["media:read", "media:delete_any"])
    const files = [file("a.png"), file("b.png")]
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing(files))
    vi.mocked(deleteMediaFiles).mockResolvedValueOnce({
      deleted: [files[0].key],
      failed: [{ key: files[1].key, reason: "storage" }],
      totalBytes: 2048,
      fileCount: 1,
    })
    renderBrowser()
    const name = await screen.findByRole("button", { name: "a.png" })
    fireEvent.keyDown(name, { key: "a", ctrlKey: true })
    await waitFor(() => expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2))
    fireEvent.keyDown(name, { key: "Delete" })

    fireEvent.click(await screen.findByRole("button", { name: "common.action.delete" }))

    await waitFor(() => expect(deleteMediaFiles).toHaveBeenCalledWith([files[0].key, files[1].key], null))
    await waitFor(() => expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(1))
  })

  it("turns the Unused toggle into a location change with unused set", async () => {
    const { onLocationChange } = renderBrowser()

    fireEvent.click(await screen.findByRole("button", { name: "mediaLibrary.toolbar.unused" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ unused: true }))
  })

  it("choosing All files in the folder picker sets allFolders and clears folder, search, type and unused", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null)])
    const { onLocationChange } = renderBrowser({
      location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, folderId: PRESS_ID, search: "logo", type: "image", unused: true },
    })

    fireEvent.click(await screen.findByRole("button", { name: "mediaLibrary.nav.jump" }))
    fireEvent.click(await screen.findByRole("option", { name: /mediaLibrary.tree.allFiles/ }))

    expect(onLocationChange).toHaveBeenCalledWith({
      ...DEFAULT_MEDIA_LIBRARY_LOCATION,
      folderId: null,
      allFolders: true,
      search: "",
      type: null,
      unused: false,
    })
  })

  it("at an All files location names All files in the folder picker and as the breadcrumb", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))

    renderBrowser({ location: ALL_FILES_LOCATION })

    await screen.findByRole("button", { name: "photo.png" })
    expect(screen.getByRole("button", { name: "mediaLibrary.nav.jump" })).toHaveTextContent("mediaLibrary.tree.allFiles")
    expect(screen.getByRole("link", { name: "mediaLibrary.tree.allFiles" })).toHaveAttribute("aria-current", "page")
  })

  it("at an All files location hides folder entries and shows each file's folder path", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null, 3), folder(LOGOS_ID, "Logos", PRESS_ID)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(
      listing([file("logo.png", { folderId: LOGOS_ID, folderPath: [{ id: PRESS_ID, name: "Press" }, { id: LOGOS_ID, name: "Logos" }] })]),
    )

    renderBrowser({ location: ALL_FILES_LOCATION })

    expect(await screen.findByRole("button", { name: "Press / Logos" })).toBeInTheDocument()
    expect(screen.queryByText("mediaLibrary.folder.fileCount")).not.toBeInTheDocument()
  })

  it("offers no New folder at an All files location to a media:organize holder", async () => {
    granted.permissions = new Set(["media:read", "media:organize"])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))

    renderBrowser({ location: ALL_FILES_LOCATION })

    await screen.findByRole("button", { name: "photo.png" })
    expect(screen.queryByRole("button", { name: "mediaLibrary.toolbar.newFolder" })).not.toBeInTheDocument()
  })

  it("shows the empty-library state, not no-results, for an empty All files listing", async () => {
    renderBrowser({ location: ALL_FILES_LOCATION })

    expect(await screen.findByText("mediaLibrary.empty.library.title")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.empty.results.clear" })).not.toBeInTheDocument()
  })

  it("passes dropped desktop files with a null folder to onUploadFiles at an All files location", async () => {
    const onUploadFiles = vi.fn()
    const dropped = new File(["data"], "new.png", { type: "image/png" })
    renderBrowser({ location: ALL_FILES_LOCATION, onUploadFiles })
    const dropZoneChild = await screen.findByRole("tablist", { name: "mediaLibrary.toolbar.type.label" })

    fireEvent.drop(dropZoneChild, { dataTransfer: { types: ["Files"], files: [dropped] } })

    expect(onUploadFiles).toHaveBeenCalledWith([dropped], null)
  })

  it("clears allFolders when a folder path is opened from the All files view", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null), folder(LOGOS_ID, "Logos", PRESS_ID)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(
      listing([file("logo.png", { folderId: LOGOS_ID, folderPath: [{ id: PRESS_ID, name: "Press" }, { id: LOGOS_ID, name: "Logos" }] })]),
    )
    const { onLocationChange } = renderBrowser({ location: ALL_FILES_LOCATION })

    fireEvent.click(await screen.findByRole("button", { name: "Press / Logos" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ folderId: LOGOS_ID, allFolders: false }))
  })

  it("shows the unused count and size of the first page in place of the breadcrumb at an unused location", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue({ items: [file("a.png")], nextCursor: null, unused: { files: 12, bytes: 4096 } })

    renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, unused: true } })

    expect(await screen.findByText('mediaLibrary.unused.summary {"count":12,"size":"4.0 KB"}')).toBeInTheDocument()
  })

  it("shows error.usageUnavailable when an unused listing answers 503", async () => {
    vi.mocked(fetchMediaFiles).mockRejectedValue(new ApiError(503, { error: "media_usage_unavailable" }))

    renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, unused: true } })

    expect(await screen.findByText("mediaLibrary.error.usageUnavailable", undefined, { timeout: 4000 })).toBeInTheDocument()
  })

  it("shows empty.unused for an empty unused listing and Show all files opens All files", async () => {
    const { onLocationChange } = renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, unused: true } })
    await screen.findByText("mediaLibrary.empty.unused.title")

    fireEvent.click(screen.getByRole("button", { name: "mediaLibrary.empty.unused.showAll" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ unused: false, allFolders: true, folderId: null }))
  })

  it("in pick mode clicking a file name picks it instead of opening the details panel", async () => {
    const photo = file("photo.png")
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([photo]))
    const pick = pickMode()
    renderBrowser({ pick })

    fireEvent.click(await screen.findByRole("button", { name: "photo.png" }))

    expect(pick.onPickedChange).toHaveBeenCalledWith([{ key: photo.key, url: photo.url, name: "photo.png" }])
    expect(screen.queryByText("mediaLibrary.details.facts.size")).not.toBeInTheDocument()
  })

  it("in pick mode shows no item menu, New folder, Unused toggle or selection bar to an organize and delete_any holder", async () => {
    granted.permissions = new Set(["media:read", "media:organize", "media:delete", "media:delete_any"])
    const photo = file("photo.png")
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([photo]))
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null, 1)])
    const pick = pickMode({ selection: "multiple", picked: [{ key: photo.key, url: photo.url, name: "photo.png" }] })

    renderBrowser({ pick })

    const tile = (await screen.findByRole("button", { name: "photo.png" })).closest("[draggable]")
    expect(screen.queryByRole("button", { name: "common.action.moreActions" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.toolbar.newFolder" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.toolbar.unused" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.selection.clear" })).not.toBeInTheDocument()
    expect(tile?.getAttribute("draggable")).toBe("false")
  })

  it("in pick mode hides the type filter for an image constraint", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))
    renderBrowser({ pick: pickMode() })

    await screen.findByRole("button", { name: "photo.png" })

    expect(screen.queryByRole("combobox", { name: "mediaLibrary.toolbar.type.label" })).not.toBeInTheDocument()
  })

  it("in pick mode offers the type filter for an any constraint", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))
    renderBrowser({ pick: pickMode({ constraint: { accept: "any", maxBytes: 1024 } }) })

    await screen.findByRole("button", { name: "photo.png" })

    expect(screen.getByRole("tablist", { name: "mediaLibrary.toolbar.type.label" })).toBeInTheDocument()
  })

  it("in pick mode lists folder entries and sends accept and maxBytes with the listing", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null, 3)])
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("photo.png")]))
    const pick = pickMode()

    renderBrowser({ pick })

    expect(await screen.findByRole("button", { name: /Press/ })).toBeInTheDocument()
    expect(fetchMediaFiles).toHaveBeenCalledWith(DEFAULT_MEDIA_LIBRARY_LOCATION, null, pick.constraint)
  })

  it("in pick mode Ctrl+A picks every displayed file in multiple mode", async () => {
    const files = [file("a.png"), file("b.png")]
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing(files))
    const pick = pickMode({ selection: "multiple" })
    renderBrowser({ pick })
    const first = await screen.findByRole("button", { name: "a.png" })

    fireEvent.keyDown(first, { key: "a", ctrlKey: true })

    expect(pick.onPickedChange).toHaveBeenCalledWith(files.map((entry) => ({ key: entry.key, url: entry.url, name: entry.name })))
  })

  it("in pick mode Ctrl+A picks nothing in single mode", async () => {
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("a.png"), file("b.png")]))
    const pick = pickMode({ selection: "single" })
    renderBrowser({ pick })
    const first = await screen.findByRole("button", { name: "a.png" })

    fireEvent.keyDown(first, { key: "a", ctrlKey: true })

    expect(pick.onPickedChange).not.toHaveBeenCalled()
  })

  it("in pick mode an empty folder shows the noMatch state with the upload button", async () => {
    vi.mocked(fetchMediaFolders).mockResolvedValue([folder(PRESS_ID, "Press", null, 4)])
    renderBrowser({
      location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, folderId: PRESS_ID },
      pick: pickMode(),
      onUploadFiles: vi.fn(),
    })

    await screen.findByText("mediaLibrary.empty.noMatch.title")

    // The toolbar's upload action and the empty state's own call to action.
    expect(screen.getAllByRole("button", { name: "mediaLibrary.upload.button" })).toHaveLength(2)
    expect(screen.queryByText("mediaLibrary.empty.folder.title")).not.toBeInTheDocument()
  })

  it("resets unused when a folder is opened from an unused location", async () => {
    const logos = { id: LOGOS_ID, name: "Logos" }
    vi.mocked(fetchMediaFiles).mockResolvedValue(listing([file("logo.png", { folderId: LOGOS_ID, folderPath: [logos] })]))
    const { onLocationChange } = renderBrowser({ location: { ...DEFAULT_MEDIA_LIBRARY_LOCATION, unused: true } })

    fireEvent.click(await screen.findByRole("button", { name: "Logos" }))

    expect(onLocationChange).toHaveBeenCalledWith(expect.objectContaining({ folderId: LOGOS_ID, unused: false }))
  })
})
