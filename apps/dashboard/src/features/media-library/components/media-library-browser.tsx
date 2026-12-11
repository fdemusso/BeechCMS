// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { MAX_MEDIA_FOLDER_DEPTH, MEDIA_BULK_LIMIT, type MediaFolder, type MediaLibraryFile } from "@beechcms/core"
import { Loader } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { isApiError } from "@/lib/http/api-error"
import { usePermissions } from "@/features/shared"
import { useFileSelection } from "../hooks/use-file-selection"
import { useMediaFiles, useMediaFolders, useMoveMediaFiles } from "../hooks/use-media-library"
import { mediaFolderPath } from "../lib/folder-tree"
import { mediaErrorCode } from "../lib/media-error"
import { isFilteredLocation, type MediaLibraryLocation } from "../lib/media-library-location"
import { readMediaLibraryViewMode, writeMediaLibraryViewMode, type MediaLibraryViewMode } from "../lib/view-mode-storage"
import { MediaDeleteFolderDialog } from "./media-delete-folder-dialog"
import { MediaFileGrid } from "./media-file-grid"
import { MediaFileList } from "./media-file-list"
import { MediaFolderDialog } from "./media-folder-dialog"
import { MediaFolderTree } from "./media-folder-tree"
import { MediaLibraryBreadcrumb } from "./media-library-breadcrumb"
import {
  MediaContentSkeleton,
  MediaFilesError,
  MediaFolderGone,
  MediaLibraryDenied,
  MediaLibraryEmpty,
  MediaNoResults,
  MediaTreeSkeleton,
} from "./media-library-states"
import { MediaLibraryToolbar } from "./media-library-toolbar"
import { MediaMoveDialog, type MediaMoveDialogProps } from "./media-move-dialog"
import { MediaRenameFileDialog } from "./media-rename-file-dialog"
import { MediaSelectionBar } from "./media-selection-bar"

export interface MediaLibraryBrowserProps {
  readonly location: MediaLibraryLocation
  readonly onLocationChange: (next: MediaLibraryLocation) => void
  /** Present when the viewer holds media:upload: enables the desktop drop zone and the upload buttons of empty states. */
  readonly onUploadFiles?: (files: readonly File[], folderId: string | null) => void
}

type DialogState =
  | { readonly kind: "newFolder" }
  | { readonly kind: "renameFolder"; readonly folder: MediaFolder }
  | { readonly kind: "renameFile"; readonly file: MediaLibraryFile }
  | { readonly kind: "move"; readonly target: MediaMoveDialogProps["target"] }
  | { readonly kind: "deleteFolder"; readonly folder: MediaFolder }

const byFolderName = (a: MediaFolder, b: MediaFolder) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
const isTypingTarget = (target: EventTarget) =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
const carriesDesktopFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files")

/**
 * The library without page chrome: folder tree, toolbar, listing, selection and dialogs. Controlled by `location`
 * so the page can bind it to the URL and the picker (Sprint 7) to local state.
 */
export function MediaLibraryBrowser({ location, onLocationChange, onUploadFiles }: MediaLibraryBrowserProps) {
  const { t } = useTranslation()
  const { canGlobally } = usePermissions()
  const organize = canGlobally("media:organize")
  const filtered = isFilteredLocation(location)

  const foldersQuery = useMediaFolders()
  const filesQuery = useMediaFiles(location)
  const moveFiles = useMoveMediaFiles()

  const folders = useMemo(() => foldersQuery.data ?? [], [foldersQuery.data])
  const files = useMemo(() => filesQuery.data?.pages.flatMap((page) => page.items) ?? [], [filesQuery.data])
  const childFolders = useMemo(
    () => (filtered ? [] : folders.filter((folder) => folder.parentId === location.folderId).sort(byFolderName)),
    [folders, filtered, location.folderId],
  )
  const foldersWithChildren = useMemo(
    () => new Set(folders.flatMap((folder) => (folder.parentId === null ? [] : [folder.parentId]))),
    [folders],
  )
  const orderedKeys = useMemo(() => files.map((file) => file.key), [files])
  const selection = useFileSelection(orderedKeys, JSON.stringify(location))

  const [viewMode, setViewMode] = useState<MediaLibraryViewMode>(readMediaLibraryViewMode)
  const [foldersSheetOpen, setFoldersSheetOpen] = useState(false)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [isDraggingDesktopFiles, setIsDraggingDesktopFiles] = useState(false)
  const loadMoreRef = useRef<HTMLButtonElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = filesQuery

  useEffect(() => {
    const target = loadMoreRef.current
    if (!target || !hasNextPage || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage()
      },
      { rootMargin: "400px" },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, files.length])

  const openFolder = (folderId: string | null) => {
    setFoldersSheetOpen(false)
    onLocationChange({ ...location, folderId, search: "", type: null })
  }

  const changeViewMode = (mode: MediaLibraryViewMode) => {
    setViewMode(mode)
    writeMediaLibraryViewMode(mode)
  }

  /** A move is one atomic request: more than the bulk limit is refused here, never split. */
  const dropKeys = async (keys: readonly string[], folderId: string | null) => {
    if (keys.length > MEDIA_BULK_LIMIT) {
      toast.error(t("mediaLibrary.selection.tooMany", { max: MEDIA_BULK_LIMIT }))
      return
    }
    try {
      const { moved } = await moveFiles.mutateAsync({ keys, folderId })
      toast.success(t("mediaLibrary.toast.moved", { count: moved }))
      selection.clear()
    } catch (error) {
      const code = mediaErrorCode(error)
      if (code === "media_folder_not_found") toast.error(t("mediaLibrary.errors.folderGone"))
      else if (code === "media_file_not_found") toast.error(t("mediaLibrary.errors.filesGone"))
      else toast.error(t("mediaLibrary.errors.failed"))
    }
  }

  const handleContentKeyDown = (event: KeyboardEvent) => {
    if (isTypingTarget(event.target)) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault()
      selection.selectAll(orderedKeys)
    } else if (event.key === "Escape" && selection.selected.size > 0) {
      selection.clear()
    }
  }

  const handleDesktopDragOver = (event: DragEvent) => {
    if (!onUploadFiles || !carriesDesktopFiles(event)) return
    event.preventDefault()
    setIsDraggingDesktopFiles(true)
  }

  const handleDesktopDrop = (event: DragEvent) => {
    if (!onUploadFiles || !carriesDesktopFiles(event)) return
    event.preventDefault()
    setIsDraggingDesktopFiles(false)
    const dropped = [...event.dataTransfer.files]
    if (dropped.length > 0) onUploadFiles(dropped, location.folderId)
  }

  const treeOrganize = organize
    ? {
        onRename: (folder: MediaFolder) => setDialog({ kind: "renameFolder", folder }),
        onMove: (folder: MediaFolder) => setDialog({ kind: "move", target: { kind: "folder", folder } }),
        onDelete: (folder: MediaFolder) => setDialog({ kind: "deleteFolder", folder }),
        onDropFiles: (keys: readonly string[], folderId: string | null) => void dropKeys(keys, folderId),
      }
    : undefined

  const renderTree = () => {
    if (foldersQuery.isPending) return <MediaTreeSkeleton />
    if (foldersQuery.isError) {
      return (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-status-danger-foreground">{t("mediaLibrary.tree.loadFailed")}</p>
          <Button variant="ghost" size="sm" onClick={() => void foldersQuery.refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      )
    }
    return (
      <MediaFolderTree
        folders={folders}
        selectedFolderId={location.folderId}
        onSelect={openFolder}
        organize={treeOrganize}
      />
    )
  }

  const renderContent = () => {
    if (filesQuery.isError) {
      const error = filesQuery.error
      if (isApiError(error) && error.status === 403) return <MediaLibraryDenied />
      if (mediaErrorCode(error) === "media_folder_not_found") return <MediaFolderGone onOpenRoot={() => openFolder(null)} />
      return <MediaFilesError onRetry={() => void filesQuery.refetch()} />
    }
    if (filesQuery.isPending || (!filtered && foldersQuery.isPending)) return <MediaContentSkeleton view={viewMode} />
    if (files.length === 0 && childFolders.length === 0) {
      // Without the folder list an empty listing may hide subfolders, so it is not "empty".
      if (!filtered && foldersQuery.isError) return <MediaFilesError onRetry={() => void foldersQuery.refetch()} />
      if (filtered) {
        return <MediaNoResults onClear={() => onLocationChange({ ...location, search: "", type: null })} />
      }
      const uploadHere = onUploadFiles && ((picked: readonly File[]) => onUploadFiles(picked, location.folderId))
      return <MediaLibraryEmpty kind={location.folderId === null ? "library" : "folder"} onUploadFiles={uploadHere} />
    }

    const View = viewMode === "list" ? MediaFileList : MediaFileGrid
    return (
      <View
        folders={childFolders}
        foldersWithChildren={foldersWithChildren}
        files={files}
        selection={selection}
        organize={organize}
        filtered={filtered}
        onOpenFolder={openFolder}
        onRenameFile={(file) => setDialog({ kind: "renameFile", file })}
        onMoveFile={(file) => setDialog({ kind: "move", target: { kind: "files", keys: [file.key] } })}
        onRenameFolder={(folder) => setDialog({ kind: "renameFolder", folder })}
        onMoveFolder={(folder) => setDialog({ kind: "move", target: { kind: "folder", folder } })}
        onDeleteFolder={(folder) => setDialog({ kind: "deleteFolder", folder })}
        onDropKeys={(keys, folderId) => void dropKeys(keys, folderId)}
      />
    )
  }

  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null)
  }

  return (
    <div className="flex gap-6">
      <aside className="hidden w-64 shrink-0 md:block">{renderTree()}</aside>

      <Sheet open={foldersSheetOpen} onOpenChange={setFoldersSheetOpen}>
        <SheetContent side="left" className="w-72 p-4">
          <SheetHeader className="p-0">
            <SheetTitle>{t("mediaLibrary.toolbar.folders")}</SheetTitle>
          </SheetHeader>
          {renderTree()}
        </SheetContent>
      </Sheet>

      <div
        className="relative flex min-w-0 flex-1 flex-col gap-4"
        onDragOver={handleDesktopDragOver}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDraggingDesktopFiles(false)
        }}
        onDrop={handleDesktopDrop}
      >
        <MediaLibraryToolbar
          location={location}
          onLocationChange={onLocationChange}
          viewMode={viewMode}
          onViewModeChange={changeViewMode}
          organize={organize}
          folderDepthReached={mediaFolderPath(folders, location.folderId).length >= MAX_MEDIA_FOLDER_DEPTH}
          onNewFolder={() => setDialog({ kind: "newFolder" })}
          onOpenFolders={() => setFoldersSheetOpen(true)}
        />
        <MediaLibraryBreadcrumb folders={folders} folderId={location.folderId} filtered={filtered} onNavigate={openFolder} />
        {selection.selected.size > 0 && (
          <MediaSelectionBar
            count={selection.selected.size}
            organize={organize}
            onMove={() => setDialog({ kind: "move", target: { kind: "files", keys: [...selection.selected] } })}
            onClear={selection.clear}
          />
        )}

        <div tabIndex={-1} onKeyDown={handleContentKeyDown} className="flex flex-col gap-4 outline-none">
          {renderContent()}
          {hasNextPage && (
            <Button ref={loadMoreRef} variant="outline" className="self-center" onClick={() => void fetchNextPage()}>
              {isFetchingNextPage && <Loader className="size-4 animate-spin" />}
              {t("mediaLibrary.loadMore")}
            </Button>
          )}
        </div>

        {isDraggingDesktopFiles && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-muted/80 text-sm font-medium text-foreground">
            {t("mediaLibrary.upload.dropHint")}
          </div>
        )}
      </div>

      {dialog?.kind === "newFolder" && (
        <MediaFolderDialog mode="create" parentId={location.folderId} open onOpenChange={closeDialog} />
      )}
      {dialog?.kind === "renameFolder" && (
        <MediaFolderDialog mode="rename" folder={dialog.folder} open onOpenChange={closeDialog} />
      )}
      {dialog?.kind === "renameFile" && <MediaRenameFileDialog file={dialog.file} open onOpenChange={closeDialog} />}
      {dialog?.kind === "move" && (
        <MediaMoveDialog
          target={dialog.target}
          startFolderId={location.folderId}
          open
          onOpenChange={closeDialog}
          onMoved={selection.clear}
        />
      )}
      {dialog?.kind === "deleteFolder" && (
        <MediaDeleteFolderDialog
          folder={dialog.folder}
          open
          onOpenChange={closeDialog}
          onDeleted={(deleted) => {
            if (location.folderId === deleted.id) openFolder(deleted.parentId)
          }}
        />
      )}
    </div>
  )
}
