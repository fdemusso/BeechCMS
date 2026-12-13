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
import { usePickSelection } from "../hooks/use-pick-selection"
import { useMediaDeleteAccess } from "../hooks/use-media-delete-access"
import { useMediaFiles, useMediaFolders, useMoveMediaFiles } from "../hooks/use-media-library"
import { mediaFolderPath } from "../lib/folder-tree"
import { canDeleteAnyFile, canDeleteFile, filesNotDeletable } from "../lib/media-delete-access"
import { mediaErrorCode } from "../lib/media-error"
import { hasDraggedMediaKeys } from "../lib/media-file-display"
import { isAllFilesLocation, isFilteredLocation, type MediaLibraryLocation } from "../lib/media-library-location"
import { constraintTypes, type MediaLibraryConstraint, type MediaPickedFile } from "../lib/media-picker"
import { readMediaLibraryViewMode, writeMediaLibraryViewMode, type MediaLibraryViewMode } from "../lib/view-mode-storage"
import { MediaDeleteDialog } from "./media-delete-dialog"
import { MediaDeleteFolderDialog } from "./media-delete-folder-dialog"
import { MediaFileDetails } from "./media-file-details"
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
  MediaUsageUnavailable,
} from "./media-library-states"
import { MediaLibraryToolbar } from "./media-library-toolbar"
import { MediaMoveDialog, type MediaMoveDialogProps } from "./media-move-dialog"
import { MediaRenameFileDialog } from "./media-rename-file-dialog"
import { MediaSelectionBar } from "./media-selection-bar"
import { MediaUnusedSummary } from "./media-unused-summary"

export interface MediaLibraryBrowserProps {
  readonly location: MediaLibraryLocation
  readonly onLocationChange: (next: MediaLibraryLocation) => void
  /** Present when the viewer holds media:upload: enables the desktop drop zone and the upload buttons of empty states. */
  readonly onUploadFiles?: (files: readonly File[], folderId: string | null) => void
  /** Present in the picker: files are chosen, not managed. */
  readonly pick?: MediaLibraryPickMode
}

export interface MediaLibraryPickMode {
  readonly selection: "single" | "multiple"
  readonly constraint: MediaLibraryConstraint
  /** Chosen files in the order they were chosen; kept across folders, searches and pages. */
  readonly picked: readonly MediaPickedFile[]
  readonly onPickedChange: (next: readonly MediaPickedFile[]) => void
}

type DialogState =
  | { readonly kind: "newFolder" }
  | { readonly kind: "renameFolder"; readonly folder: MediaFolder }
  | { readonly kind: "renameFile"; readonly file: MediaLibraryFile }
  | { readonly kind: "move"; readonly target: MediaMoveDialogProps["target"] }
  | { readonly kind: "deleteFolder"; readonly folder: MediaFolder }
  | { readonly kind: "deleteFiles"; readonly files: readonly MediaLibraryFile[] }

const byFolderName = (a: MediaFolder, b: MediaFolder) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
const isTypingTarget = (target: EventTarget) =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
// Chrome adds "Files" when an <img> is dragged, so a library move would read as an upload of its own file.
const carriesDesktopFiles = (event: DragEvent) =>
  !hasDraggedMediaKeys(event.dataTransfer) && Array.from(event.dataTransfer.types).includes("Files")

/**
 * The library without page chrome: folder tree, toolbar, listing, selection and dialogs. Controlled by `location`
 * so the page can bind it to the URL and the picker to local state.
 * With `pick` it only chooses files: management, deletion and the details panel are off.
 */
export function MediaLibraryBrowser({ location, onLocationChange, onUploadFiles, pick }: MediaLibraryBrowserProps) {
  const { t } = useTranslation()
  const { canGlobally } = usePermissions()
  const organize = !pick && canGlobally("media:organize")
  const access = useMediaDeleteAccess()
  const filtered = isFilteredLocation(location)

  const foldersQuery = useMediaFolders()
  const filesQuery = useMediaFiles(location, pick?.constraint)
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
  const fileSelection = useFileSelection(orderedKeys, JSON.stringify(location))
  const pickSelection = usePickSelection(pick, files)
  const selection = pick ? pickSelection : fileSelection
  const selectedFiles = useMemo(() => files.filter((file) => selection.selected.has(file.key)), [files, selection.selected])
  const unusedSummary = filesQuery.data?.pages[0]?.unused ?? undefined

  const [viewMode, setViewMode] = useState<MediaLibraryViewMode>(readMediaLibraryViewMode)
  const [foldersSheetOpen, setFoldersSheetOpen] = useState(false)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  // The file as it was when the panel opened: it stays shown until the usage check says it is gone.
  const [detailSnapshot, setDetailSnapshot] = useState<MediaLibraryFile | null>(null)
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
    onLocationChange({ ...location, folderId, allFolders: false, search: "", type: null, unused: false })
  }

  const openAllFiles = () => {
    setFoldersSheetOpen(false)
    onLocationChange({ ...location, folderId: null, allFolders: true, search: "", type: null, unused: false })
  }

  const detailFile = detailSnapshot && (files.find((file) => file.key === detailSnapshot.key) ?? detailSnapshot)
  const deleteHandlerFor = (file: MediaLibraryFile) =>
    !pick && canDeleteFile(file, access) ? () => setDialog({ kind: "deleteFiles", files: [file] }) : undefined

  const selectionDeleteDisabledReason = (): string | undefined => {
    if (selection.selected.size > MEDIA_BULK_LIMIT) return t("mediaLibrary.delete.tooMany", { max: MEDIA_BULK_LIMIT })
    const foreign = filesNotDeletable(selectedFiles, access).length
    return foreign > 0 ? t("mediaLibrary.delete.notYours", { count: foreign }) : undefined
  }
  const deleteDisabledReason = selectionDeleteDisabledReason()
  const openSelectionDelete = () => setDialog({ kind: "deleteFiles", files: selectedFiles })

  const handleDeleted = ({ deleted, failedKeys }: { deleted: readonly string[]; failedKeys: readonly string[] }) => {
    if (deleted.length > 0) toast.success(t("mediaLibrary.toast.deleted", { count: deleted.length }))
    if (failedKeys.length > 0) toast.error(t("mediaLibrary.toast.deleteFailed", { count: failedKeys.length }))
    if (failedKeys.length > 0) selection.selectAll(failedKeys)
    else selection.clear()
    if (detailSnapshot && deleted.includes(detailSnapshot.key)) setDetailSnapshot(null)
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
    if (pick) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
        event.preventDefault()
        if (pick.selection === "multiple") selection.selectAll(orderedKeys)
      }
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault()
      selection.selectAll(orderedKeys)
    } else if (event.key === "Delete" || (event.key === "Backspace" && event.metaKey)) {
      // Only opens the dialog; nothing is sent until the viewer clicks inside it.
      if (selection.selected.size === 0 || !canDeleteAnyFile(access) || deleteDisabledReason !== undefined) return
      event.preventDefault()
      openSelectionDelete()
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
        allFiles={{ selected: isAllFilesLocation(location), onSelect: openAllFiles }}
        organize={treeOrganize}
      />
    )
  }

  const renderContent = () => {
    if (filesQuery.isError) {
      const error = filesQuery.error
      if (isApiError(error) && error.status === 403) return <MediaLibraryDenied />
      if (location.unused && mediaErrorCode(error) === "media_usage_unavailable") {
        return <MediaUsageUnavailable onRetry={() => void filesQuery.refetch()} />
      }
      if (mediaErrorCode(error) === "media_folder_not_found") return <MediaFolderGone onOpenRoot={() => openFolder(null)} />
      return <MediaFilesError onRetry={() => void filesQuery.refetch()} />
    }
    if (filesQuery.isPending || (!filtered && foldersQuery.isPending)) return <MediaContentSkeleton view={viewMode} />
    if (files.length === 0 && childFolders.length === 0) {
      // Without the folder list an empty listing may hide subfolders, so it is not "empty".
      if (!filtered && foldersQuery.isError) return <MediaFilesError onRetry={() => void foldersQuery.refetch()} />
      if (location.unused && location.search === "" && location.type === null) {
        return <MediaLibraryEmpty kind="unused" onShowAll={openAllFiles} />
      }
      const uploadHere = onUploadFiles && ((picked: readonly File[]) => onUploadFiles(picked, location.folderId))
      // A folder's count includes files the field rejects, so "empty" would be false in the picker.
      if (pick && (isAllFilesLocation(location) || !filtered)) return <MediaLibraryEmpty kind="noMatch" onUploadFiles={uploadHere} />
      if (isAllFilesLocation(location)) return <MediaLibraryEmpty kind="library" onUploadFiles={uploadHere} />
      if (filtered) {
        return <MediaNoResults onClear={() => onLocationChange({ ...location, search: "", type: null, unused: false })} />
      }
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
        onOpenFile={pick ? (file) => selection.toggle(file.key) : setDetailSnapshot}
        deleteHandlerFor={deleteHandlerFor}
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
          organize={organize && !location.allFolders}
          folderDepthReached={mediaFolderPath(folders, location.folderId).length >= MAX_MEDIA_FOLDER_DEPTH}
          onNewFolder={() => setDialog({ kind: "newFolder" })}
          onOpenFolders={() => setFoldersSheetOpen(true)}
          onUploadFiles={onUploadFiles && !pick ? (picked) => onUploadFiles(picked, location.folderId) : undefined}
          types={pick ? constraintTypes(pick.constraint) : undefined}
          showUnused={!pick}
        />
        {!pick && location.unused ? (
          <MediaUnusedSummary summary={unusedSummary} />
        ) : (
          <MediaLibraryBreadcrumb
            folders={folders}
            folderId={location.folderId}
            filtered={filtered}
            allFiles={isAllFilesLocation(location)}
            onNavigate={openFolder}
          />
        )}
        {!pick && selection.selected.size > 0 && (
          <MediaSelectionBar
            count={selection.selected.size}
            organize={organize}
            onMove={() => setDialog({ kind: "move", target: { kind: "files", keys: [...selection.selected] } })}
            onClear={selection.clear}
            onDelete={canDeleteAnyFile(access) ? openSelectionDelete : undefined}
            deleteDisabledReason={deleteDisabledReason}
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
            {location.allFolders
              ? t("mediaLibrary.upload.dropHintTo", { folder: t("mediaLibrary.tree.root") })
              : t("mediaLibrary.upload.dropHint")}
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
      {dialog?.kind === "deleteFiles" && (
        <MediaDeleteDialog files={dialog.files} open onOpenChange={closeDialog} onDeleted={handleDeleted} />
      )}
      {!pick && (
        <MediaFileDetails
          file={detailFile}
          onClose={() => setDetailSnapshot(null)}
          onOpenFolder={openFolder}
          onRename={organize ? (file) => setDialog({ kind: "renameFile", file }) : undefined}
          onMove={organize ? (file) => setDialog({ kind: "move", target: { kind: "files", keys: [file.key] } }) : undefined}
          onDelete={detailFile && canDeleteFile(detailFile, access) ? (file) => setDialog({ kind: "deleteFiles", files: [file] }) : undefined}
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
