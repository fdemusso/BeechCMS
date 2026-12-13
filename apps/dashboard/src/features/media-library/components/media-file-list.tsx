// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { MediaFolder } from "@beechcms/core"
import { Folder } from "@/components/icons"
import { Checkbox } from "@/components/ui/checkbox"
import { RelativeTime } from "@/components/ui/relative-time"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { formatMediaBytes, startMediaKeysDrag } from "../lib/media-file-display"
import { draggedKeysFor, useFolderPathLabel, type MediaContentViewProps } from "./media-file-grid"
import { MediaFileThumbnail } from "./media-file-thumbnail"
import { useMediaKeysDropTarget } from "./media-folder-tree"
import { MediaItemContextMenu, MediaItemMenu } from "./media-item-menu"

const HEADER_CLASS = "bg-muted text-xs font-medium text-muted-foreground"

function FolderRow({
  folder,
  hasChildren,
  columnCount,
  organize,
  onOpen,
  onRename,
  onMove,
  onDelete,
  onDropKeys,
}: {
  readonly folder: MediaFolder
  readonly hasChildren: boolean
  readonly columnCount: number
  readonly organize: boolean
  readonly onOpen: () => void
  readonly onRename: () => void
  readonly onMove: () => void
  readonly onDelete: () => void
  readonly onDropKeys: (keys: readonly string[]) => void
}) {
  const { t } = useTranslation()
  const drop = useMediaKeysDropTarget(organize ? onDropKeys : undefined)
  const deleteDisabledReason = folder.fileCount > 0 || hasChildren ? t("mediaLibrary.folder.notEmpty") : undefined
  const row = (
    <TableRow {...drop.handlers} className={cn("group hover:bg-muted/50", drop.isOver && "bg-muted-strong")}>
      <TableCell colSpan={columnCount - 1}>
        <button type="button" onClick={onOpen} className="flex cursor-pointer items-center gap-3 text-left">
          <Folder className="size-5 shrink-0 text-muted-foreground" />
          <span className="text-sm font-medium">{folder.name}</span>
          <span className="text-xs text-muted-foreground">
            {t("mediaLibrary.folder.fileCount", { count: folder.fileCount })}
          </span>
        </button>
      </TableCell>
      <TableCell>
        {organize && (
          <MediaItemMenu
            className="opacity-0 group-hover:opacity-100 focus-within:opacity-100"
            onRename={onRename}
            onMove={onMove}
            onDelete={onDelete}
            deleteDisabledReason={deleteDisabledReason}
          />
        )}
      </TableCell>
    </TableRow>
  )
  if (!organize) return row
  return (
    <MediaItemContextMenu onRename={onRename} onMove={onMove} onDelete={onDelete} deleteDisabledReason={deleteDisabledReason}>
      {row}
    </MediaItemContextMenu>
  )
}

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
  // checkbox, name, type, size, usage, uploaded, [folder], menu
  const columnCount = filtered ? 8 : 7

  return (
    <Table>
      <TableHeader>
        <TableRow className={HEADER_CLASS}>
          <TableHead className="w-10" />
          <TableHead>{t("mediaLibrary.list.columns.name")}</TableHead>
          <TableHead>{t("mediaLibrary.list.columns.type")}</TableHead>
          <TableHead>{t("mediaLibrary.list.columns.size")}</TableHead>
          <TableHead>{t("mediaLibrary.list.columns.usage")}</TableHead>
          <TableHead>{t("mediaLibrary.list.columns.uploaded")}</TableHead>
          {filtered && <TableHead>{t("mediaLibrary.list.columns.folder")}</TableHead>}
          <TableHead className="w-10" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {folders.map((folder) => (
          <FolderRow
            key={folder.id}
            folder={folder}
            hasChildren={foldersWithChildren.has(folder.id)}
            columnCount={columnCount}
            organize={organize}
            onOpen={() => onOpenFolder(folder.id)}
            onRename={() => onRenameFolder(folder)}
            onMove={() => onMoveFolder(folder)}
            onDelete={() => onDeleteFolder(folder)}
            onDropKeys={(keys) => onDropKeys(keys, folder.id)}
          />
        ))}
        {files.map((file) => {
          const selected = selection.selected.has(file.key)
          const onDelete = deleteHandlerFor(file)
          const row = (
            <TableRow
              key={file.key}
              draggable={organize}
              onDragStart={(event) => startMediaKeysDrag(event.dataTransfer, draggedKeysFor(file, selection))}
              onClick={(event) => selection.toggle(file.key, { range: event.shiftKey })}
              className={cn("group cursor-pointer hover:bg-muted/50", selected && "bg-muted")}
            >
              <TableCell>
                <Checkbox
                  checked={selected}
                  aria-label={t("mediaLibrary.file.select", { name: file.name })}
                  onClick={(event) => {
                    event.stopPropagation()
                    selection.toggle(file.key, { range: event.shiftKey })
                  }}
                />
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-3">
                  <MediaFileThumbnail file={file} className="size-8 shrink-0 rounded-control" />
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpenFile(file)
                    }}
                    className="cursor-pointer truncate text-left text-sm font-medium hover:underline"
                  >
                    {file.name}
                  </button>
                </div>
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">{t(`mediaLibrary.toolbar.type.${file.type}`)}</TableCell>
              <TableCell className="text-sm text-muted-foreground">{formatMediaBytes(file.sizeBytes, i18n.language)}</TableCell>
              <TableCell className="text-sm text-muted-foreground">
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
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                <RelativeTime value={file.createdAt} />
              </TableCell>
              {filtered && (
                <TableCell>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpenFolder(file.folderId)
                    }}
                    className="cursor-pointer text-sm text-muted-foreground hover:underline"
                  >
                    {folderPathLabel(file)}
                  </button>
                </TableCell>
              )}
              <TableCell>
                {(organize || onDelete) && (
                  <MediaItemMenu
                    className="opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                    onRename={organize ? () => onRenameFile(file) : undefined}
                    onMove={organize ? () => onMoveFile(file) : undefined}
                    onDelete={onDelete}
                    deleteLabel={t("mediaLibrary.actions.delete")}
                  />
                )}
              </TableCell>
            </TableRow>
          )
          return (
            <MediaItemContextMenu
              key={file.key}
              onRename={organize ? () => onRenameFile(file) : undefined}
              onMove={organize ? () => onMoveFile(file) : undefined}
              onDelete={onDelete}
              deleteLabel={t("mediaLibrary.actions.delete")}
            >
              {row}
            </MediaItemContextMenu>
          )
        })}
      </TableBody>
    </Table>
  )
}
