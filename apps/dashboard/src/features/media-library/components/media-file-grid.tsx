// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { MediaFolder, MediaLibraryFile } from "@beechcms/core"
import { Folder } from "@/components/icons"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"
import type { FileSelection } from "../hooks/use-file-selection"
import { formatMediaBytes, startMediaKeysDrag } from "../lib/media-file-display"
import { MediaFileThumbnail } from "./media-file-thumbnail"
import { useMediaKeysDropTarget } from "../hooks/use-media-keys-drop-target"
import { MediaItemContextMenu, MediaItemMenu } from "./media-item-menu"

/** What the grid and the list both render and report: one contract, two layouts. */
export interface MediaContentViewProps {
  /** Child folders of the current folder; empty while a search or filter is active. */
  readonly folders: readonly MediaFolder[]
  /** Ids of folders that contain subfolders: with a file count of 0 they are still not deletable. */
  readonly foldersWithChildren: ReadonlySet<string>
  readonly files: readonly MediaLibraryFile[]
  readonly selection: FileSelection
  /** Viewer holds media:organize: menus, drag sources and drop targets exist only then. */
  readonly organize: boolean
  readonly filtered: boolean
  readonly onOpenFolder: (folderId: string | null) => void
  readonly onRenameFile: (file: MediaLibraryFile) => void
  readonly onMoveFile: (file: MediaLibraryFile) => void
  readonly onRenameFolder: (folder: MediaFolder) => void
  readonly onMoveFolder: (folder: MediaFolder) => void
  readonly onDeleteFolder: (folder: MediaFolder) => void
  readonly onDropKeys: (keys: readonly string[], folderId: string | null) => void
  readonly onOpenFile: (file: MediaLibraryFile) => void
  /** Present for the files the viewer may delete; the item menu then offers Delete. */
  readonly deleteHandlerFor: (file: MediaLibraryFile) => (() => void) | undefined
}

/** The dragged file carries the whole selection when it is part of it, else only itself. */
export function draggedKeysFor(file: Pick<MediaLibraryFile, "key">, selection: FileSelection): string[] {
  return selection.selected.has(file.key) ? [...selection.selected] : [file.key]
}

/** Folder path of a file found by search, as one line: the library root reads as the root label. */
export function useFolderPathLabel() {
  const { t } = useTranslation()
  return (file: Pick<MediaLibraryFile, "folderPath">) =>
    file.folderPath.length === 0 ? t("mediaLibrary.tree.root") : file.folderPath.map((segment) => segment.name).join(" / ")
}

export function FolderTile({
  folder,
  hasChildren,
  organize,
  onOpen,
  onRename,
  onMove,
  onDelete,
  onDropKeys,
}: {
  readonly folder: MediaFolder
  readonly hasChildren: boolean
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
  const tile = (
    <div
      {...drop.handlers}
      className={cn(
        "group flex items-center gap-1 rounded-lg border border-border p-2 hover:bg-muted/50",
        drop.isOver && "bg-muted-strong",
      )}
    >
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 p-1 text-left">
        <Folder className="size-6 shrink-0 text-muted-foreground" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{folder.name}</span>
          <span className="block text-xs text-muted-foreground">
            {t("mediaLibrary.folder.fileCount", { count: folder.fileCount })}
          </span>
        </span>
      </button>
      {organize && (
        <MediaItemMenu
          className="opacity-0 group-hover:opacity-100 focus-within:opacity-100"
          onRename={onRename}
          onMove={onMove}
          onDelete={onDelete}
          deleteDisabledReason={deleteDisabledReason}
        />
      )}
    </div>
  )
  if (!organize) return tile
  return (
    <MediaItemContextMenu onRename={onRename} onMove={onMove} onDelete={onDelete} deleteDisabledReason={deleteDisabledReason}>
      {tile}
    </MediaItemContextMenu>
  )
}

function FileTile({
  file,
  selection,
  organize,
  filtered,
  onOpenFolder,
  onOpen,
  onRename,
  onMove,
  onDelete,
}: {
  readonly file: MediaLibraryFile
  readonly selection: FileSelection
  readonly organize: boolean
  readonly filtered: boolean
  readonly onOpenFolder: (folderId: string | null) => void
  readonly onOpen: () => void
  readonly onRename: () => void
  readonly onMove: () => void
  readonly onDelete: (() => void) | undefined
}) {
  const { t, i18n } = useTranslation()
  const folderPathLabel = useFolderPathLabel()
  const selected = selection.selected.has(file.key)
  const selecting = selection.selected.size > 0

  const tile = (
    <div
      draggable={organize}
      onDragStart={(event) => startMediaKeysDrag(event.dataTransfer, draggedKeysFor(file, selection))}
      onClick={(event) => selection.toggle(file.key, { range: event.shiftKey })}
      className={cn("group flex cursor-pointer flex-col gap-2 rounded-lg p-2 hover:bg-muted/50", selected && "bg-muted")}
    >
      <div className="relative">
        <MediaFileThumbnail file={file} className="aspect-square w-full rounded-lg" />
        <Checkbox
          checked={selected}
          aria-label={t("mediaLibrary.file.select", { name: file.name })}
          onClick={(event) => {
            event.stopPropagation()
            selection.toggle(file.key, { range: event.shiftKey })
          }}
          className={cn(
            "absolute left-2 top-2 bg-background focus-visible:opacity-100",
            selecting || selected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
          )}
        />
        {(organize || onDelete) && (
          <MediaItemMenu
            className="absolute right-1 top-1 rounded-control bg-background opacity-0 group-hover:opacity-100 focus-within:opacity-100"
            onRename={organize ? onRename : undefined}
            onMove={organize ? onMove : undefined}
            onDelete={onDelete}
            deleteLabel={t("mediaLibrary.actions.delete")}
          />
        )}
      </div>
      <div className="min-w-0">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onOpen()
          }}
          className="block max-w-full cursor-pointer truncate text-left text-sm font-medium hover:underline"
        >
          {file.name}
        </button>
        <p className="truncate text-xs text-muted-foreground">
          {formatMediaBytes(file.sizeBytes, i18n.language)} · {t(`mediaLibrary.toolbar.type.${file.type}`)}
        </p>
        {filtered && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onOpenFolder(file.folderId)
            }}
            className="block max-w-full cursor-pointer truncate text-xs text-muted-foreground hover:underline"
          >
            {folderPathLabel(file)}
          </button>
        )}
      </div>
    </div>
  )
  return (
    <MediaItemContextMenu
      onRename={organize ? onRename : undefined}
      onMove={organize ? onMove : undefined}
      onDelete={onDelete}
      deleteLabel={t("mediaLibrary.actions.delete")}
    >
      {tile}
    </MediaItemContextMenu>
  )
}

export function MediaFileGrid({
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
  return (
    <div className="flex flex-col gap-6">
      {folders.length > 0 && (
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
          {folders.map((folder) => (
            <FolderTile
              key={folder.id}
              folder={folder}
              hasChildren={foldersWithChildren.has(folder.id)}
              organize={organize}
              onOpen={() => onOpenFolder(folder.id)}
              onRename={() => onRenameFolder(folder)}
              onMove={() => onMoveFolder(folder)}
              onDelete={() => onDeleteFolder(folder)}
              onDropKeys={(keys) => onDropKeys(keys, folder.id)}
            />
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))" }}>
          {files.map((file) => (
            <FileTile
              key={file.key}
              file={file}
              selection={selection}
              organize={organize}
              filtered={filtered}
              onOpenFolder={onOpenFolder}
              onOpen={() => onOpenFile(file)}
              onRename={() => onRenameFile(file)}
              onMove={() => onMoveFile(file)}
              onDelete={deleteHandlerFor(file)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
