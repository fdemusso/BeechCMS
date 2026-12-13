// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMemo, type DragEvent, type HTMLAttributes, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import type { ColumnDef, VisibilityState } from "@tanstack/react-table"
import type { MediaFolder, MediaLibraryFile } from "@beechcms/core"
import { Folder } from "@/components/icons"
import { Checkbox } from "@/components/ui/checkbox"
import { DataTable } from "@/components/ui/data-table"
import { RelativeTime } from "@/components/ui/relative-time"
import { cn } from "@/lib/utils"
import { formatMediaBytes, hasDraggedMediaKeys, readDraggedMediaKeys, startMediaKeysDrag } from "../lib/media-file-display"
import { draggedKeysFor, useFolderPathLabel, type MediaContentViewProps } from "./media-file-grid"
import { MediaFileThumbnail } from "./media-file-thumbnail"
import { MediaItemContextItems, MediaItemMenu } from "./media-item-menu"

/** Folders and files share one table: a row is one or the other. */
type MediaListRow =
  | { readonly kind: "folder"; readonly id: string; readonly folder: MediaFolder; readonly hasChildren: boolean }
  | { readonly kind: "file"; readonly id: string; readonly file: MediaLibraryFile }

const CELL_TEXT_CLASS = "block truncate text-sm text-muted-foreground"
// Set by the drop handlers on the row itself, so highlighting a target never re-renders the table.
const DROP_OVER_CLASS = "data-[drop-over=true]:bg-muted-strong"

function folderDropProps(onDropKeys: (keys: readonly string[]) => void): HTMLAttributes<HTMLTableRowElement> {
  return {
    onDragOver: (event: DragEvent<HTMLTableRowElement>) => {
      if (!hasDraggedMediaKeys(event.dataTransfer)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "move"
      event.currentTarget.dataset.dropOver = "true"
    },
    onDragLeave: (event: DragEvent<HTMLTableRowElement>) => {
      delete event.currentTarget.dataset.dropOver
    },
    onDrop: (event: DragEvent<HTMLTableRowElement>) => {
      if (!hasDraggedMediaKeys(event.dataTransfer)) return
      event.preventDefault()
      delete event.currentTarget.dataset.dropOver
      const keys = readDraggedMediaKeys(event.dataTransfer)
      if (keys.length > 0) onDropKeys(keys)
    },
  }
}

/** The library as a DataTable: the same frame, header, density and row menus as the content table. */
export function MediaFileList({
  folders,
  foldersWithChildren,
  files,
  selection,
  organize,
  filtered,
  onOpenFolder,
  onRenameFile,
  onMoveFile,
  onRenameFolder,
  onMoveFolder,
  onDeleteFolder,
  onDropKeys,
  onOpenFile,
  deleteHandlerFor,
}: MediaContentViewProps) {
  const { t, i18n } = useTranslation()
  const folderPathLabel = useFolderPathLabel()

  const rows = useMemo<MediaListRow[]>(
    () => [
      ...folders.map((folder): MediaListRow => ({ kind: "folder", id: folder.id, folder, hasChildren: foldersWithChildren.has(folder.id) })),
      ...files.map((file): MediaListRow => ({ kind: "file", id: file.key, file })),
    ],
    [folders, foldersWithChildren, files],
  )

  const folderNotEmptyReason = (row: Extract<MediaListRow, { kind: "folder" }>) =>
    row.folder.fileCount > 0 || row.hasChildren ? t("mediaLibrary.folder.notEmpty") : undefined

  const columns = useMemo<ColumnDef<MediaListRow>[]>(() => {
    const allSelected = files.length > 0 && files.every((file) => selection.selected.has(file.key))
    const fileOnly = (render: (file: MediaLibraryFile) => ReactNode) => ({ row }: { row: { original: MediaListRow } }) =>
      row.original.kind === "file" ? render(row.original.file) : null

    return [
      {
        id: "select",
        size: 40,
        enableResizing: false,
        enableSorting: false,
        enableHiding: false,
        header: () =>
          files.length > 0 ? (
            <Checkbox
              checked={allSelected}
              onCheckedChange={() => (allSelected ? selection.clear() : selection.selectAll(files.map((file) => file.key)))}
              aria-label={t("common.selectAll")}
            />
          ) : null,
        cell: fileOnly((file) => (
          <Checkbox
            checked={selection.selected.has(file.key)}
            aria-label={t("mediaLibrary.file.select", { name: file.name })}
            onClick={(event) => {
              event.stopPropagation()
              selection.toggle(file.key, { range: event.shiftKey })
            }}
          />
        )),
      },
      {
        id: "name",
        size: 320,
        enableSorting: false,
        enableHiding: false,
        header: t("mediaLibrary.list.columns.name"),
        cell: ({ row }) => {
          const entry = row.original
          if (entry.kind === "folder") {
            return (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onOpenFolder(entry.folder.id)
                }}
                className="flex min-w-0 cursor-pointer items-center gap-3 text-left"
              >
                <Folder className="size-5 shrink-0 text-muted-foreground" />
                <span className="truncate text-sm font-medium hover:underline">{entry.folder.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t("mediaLibrary.folder.fileCount", { count: entry.folder.fileCount })}
                </span>
              </button>
            )
          }
          return (
            <div className="flex min-w-0 items-center gap-3">
              <MediaFileThumbnail file={entry.file} className="size-8 shrink-0 rounded-control" />
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onOpenFile(entry.file)
                }}
                className="min-w-0 cursor-pointer truncate text-left text-sm font-medium hover:underline"
              >
                {entry.file.name}
              </button>
            </div>
          )
        },
      },
      {
        id: "type",
        size: 120,
        enableSorting: false,
        header: t("mediaLibrary.list.columns.type"),
        cell: fileOnly((file) => <span className={CELL_TEXT_CLASS}>{t(`mediaLibrary.toolbar.type.${file.type}`)}</span>),
      },
      {
        id: "size",
        size: 100,
        enableSorting: false,
        header: t("mediaLibrary.list.columns.size"),
        cell: fileOnly((file) => <span className={CELL_TEXT_CLASS}>{formatMediaBytes(file.sizeBytes, i18n.language)}</span>),
      },
      {
        id: "usage",
        size: 120,
        enableSorting: false,
        header: t("mediaLibrary.list.columns.usage"),
        cell: fileOnly((file) => (
          <span className={CELL_TEXT_CLASS}>
            {file.usageCount === null ? (
              <>
                <span aria-hidden>—</span>
                <span className="sr-only">{t("mediaLibrary.list.usageUnknown")}</span>
              </>
            ) : file.usageCount === 0 ? (
              t("mediaLibrary.list.unused")
            ) : (
              t("mediaLibrary.list.usageCount", { count: file.usageCount })
            )}
          </span>
        )),
      },
      {
        id: "uploaded",
        size: 140,
        enableSorting: false,
        header: t("mediaLibrary.list.columns.uploaded"),
        cell: fileOnly((file) => (
          <span className={CELL_TEXT_CLASS}>
            <RelativeTime value={file.createdAt} />
          </span>
        )),
      },
      {
        id: "folder",
        size: 180,
        enableSorting: false,
        header: t("mediaLibrary.list.columns.folder"),
        cell: fileOnly((file) => (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onOpenFolder(file.folderId)
            }}
            className="block max-w-full cursor-pointer truncate text-left text-sm text-muted-foreground hover:underline"
          >
            {folderPathLabel(file)}
          </button>
        )),
      },
      {
        id: "actions",
        size: 48,
        enableResizing: false,
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => {
          const entry = row.original
          if (entry.kind === "folder") {
            if (!organize) return null
            return (
              <MediaItemMenu
                onRename={() => onRenameFolder(entry.folder)}
                onMove={() => onMoveFolder(entry.folder)}
                onDelete={() => onDeleteFolder(entry.folder)}
                deleteDisabledReason={folderNotEmptyReason(entry)}
              />
            )
          }
          const onDelete = deleteHandlerFor(entry.file)
          if (!organize && !onDelete) return null
          return (
            <MediaItemMenu
              onRename={organize ? () => onRenameFile(entry.file) : undefined}
              onMove={organize ? () => onMoveFile(entry.file) : undefined}
              onDelete={onDelete}
              deleteLabel={t("mediaLibrary.actions.delete")}
            />
          )
        },
      },
    ]
    // folderNotEmptyReason reads only `t`, already a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, i18n.language, files, selection, organize, onOpenFolder, onOpenFile, onRenameFile, onMoveFile, onRenameFolder, onMoveFolder, onDeleteFolder, deleteHandlerFor, folderPathLabel])

  const columnVisibility = useMemo<VisibilityState>(() => ({ folder: filtered }), [filtered])

  const contextMenuFor = (entry: MediaListRow) => {
    if (entry.kind === "folder") {
      if (!organize) return null
      return (
        <MediaItemContextItems
          onRename={() => onRenameFolder(entry.folder)}
          onMove={() => onMoveFolder(entry.folder)}
          onDelete={() => onDeleteFolder(entry.folder)}
          deleteDisabledReason={folderNotEmptyReason(entry)}
        />
      )
    }
    const onDelete = deleteHandlerFor(entry.file)
    if (!organize && !onDelete) return null
    return (
      <MediaItemContextItems
        onRename={organize ? () => onRenameFile(entry.file) : undefined}
        onMove={organize ? () => onMoveFile(entry.file) : undefined}
        onDelete={onDelete}
        deleteLabel={t("mediaLibrary.actions.delete")}
      />
    )
  }

  const rowProps = (entry: MediaListRow): HTMLAttributes<HTMLTableRowElement> | undefined => {
    if (entry.kind === "folder") return organize ? folderDropProps((keys) => onDropKeys(keys, entry.folder.id)) : undefined
    return {
      draggable: organize,
      onDragStart: (event) => startMediaKeysDrag(event.dataTransfer, draggedKeysFor(entry.file, selection)),
      onClick: (event) => selection.toggle(entry.file.key, { range: event.shiftKey }),
    }
  }

  const rowClassName = (entry: MediaListRow) =>
    cn(
      "group",
      entry.kind === "folder" && DROP_OVER_CLASS,
      entry.kind === "file" && "cursor-pointer",
      entry.kind === "file" && selection.selected.has(entry.file.key) && "bg-muted",
    )

  return (
    <DataTable
      columns={columns}
      data={rows}
      getRowId={(entry) => entry.id}
      columnVisibility={columnVisibility}
      enableColumnResizing
      // Every loaded row is on screen: paging, sorting and the footer belong to the server and the toolbar.
      manualPagination
      manualSorting
      pageSize={Math.max(1, rows.length)}
      totalRows={rows.length}
      hideFooter
      getRowClassName={rowClassName}
      getRowProps={rowProps}
      onRowDoubleClick={(entry) => (entry.kind === "folder" ? onOpenFolder(entry.folder.id) : onOpenFile(entry.file))}
      renderRowContextMenuContent={(entry) => contextMenuFor(entry)}
    />
  )
}
