// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useMemo, useState, type ComponentType, type DragEvent, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import type { MediaFolder } from "@beechcms/core"
import { ArrowRight2, Folder, FolderFiles, FolderOpen } from "@/components/icons"
import { cn } from "@/lib/utils"
import { buildMediaFolderTree, mediaFolderPath, type MediaFolderNode } from "../lib/folder-tree"
import { hasDraggedMediaKeys, readDraggedMediaKeys } from "../lib/media-file-display"
import { MediaItemMenu } from "./media-item-menu"

export interface MediaFolderTreeProps {
  readonly folders: readonly MediaFolder[]
  readonly selectedFolderId: string | null
  readonly onSelect: (folderId: string | null) => void
  /** The page tree only: the All files entry above the library root. */
  readonly allFiles?: { readonly selected: boolean; readonly onSelect: () => void }
  /** Folders that cannot be chosen: the moved folder and its descendants, in the move dialog. */
  readonly disabledIds?: ReadonlySet<string>
  /** The page tree only, for viewers holding media:organize: folder menus and file drops. */
  readonly organize?: {
    readonly onRename: (folder: MediaFolder) => void
    readonly onMove: (folder: MediaFolder) => void
    readonly onDelete: (folder: MediaFolder) => void
    readonly onDropFiles: (keys: readonly string[], folderId: string | null) => void
  }
}

/**
 * Handlers that make an element accept library files dragged from the grid or the list. Disabled
 * (no handlers, never "over") when `onDropKeys` is absent. Desktop files never match.
 */
export function useMediaKeysDropTarget(onDropKeys: ((keys: readonly string[]) => void) | undefined) {
  const [isOver, setIsOver] = useState(false)
  if (!onDropKeys) return { isOver: false, handlers: {} }

  const handlers = {
    onDragOver: (event: DragEvent) => {
      if (!hasDraggedMediaKeys(event.dataTransfer)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "move"
      setIsOver(true)
    },
    onDragLeave: () => setIsOver(false),
    onDrop: (event: DragEvent) => {
      if (!hasDraggedMediaKeys(event.dataTransfer)) return
      event.preventDefault()
      setIsOver(false)
      const keys = readDraggedMediaKeys(event.dataTransfer)
      if (keys.length > 0) onDropKeys(keys)
    },
  }
  return { isOver, handlers }
}

interface RowProps {
  readonly selected: boolean
  readonly disabled: boolean
  readonly depth: number
  readonly label: string
  readonly onSelect: () => void
  readonly onDropKeys?: (keys: readonly string[]) => void
  readonly leading: ReactNode
  readonly trailing?: ReactNode
  /** Replaces the folder icon pair. */
  readonly icon?: ComponentType<{ className?: string }>
}

function TreeRow({ selected, disabled, depth, label, onSelect, onDropKeys, leading, trailing, icon: Icon }: RowProps) {
  const drop = useMediaKeysDropTarget(onDropKeys)
  return (
    <div
      {...drop.handlers}
      style={{ paddingLeft: depth * 12 }}
      className={cn(
        "group flex items-center gap-1 rounded-control pr-1 hover:bg-muted/50",
        selected && "bg-muted",
        drop.isOver && "bg-muted-strong",
      )}
    >
      {leading}
      <button
        type="button"
        aria-current={selected ? "page" : undefined}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) onSelect()
        }}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 text-left text-sm",
          selected && "font-medium",
          disabled && "cursor-not-allowed text-muted-foreground",
        )}
      >
        {Icon ? (
          <Icon className="size-4 shrink-0" />
        ) : selected ? (
          <FolderOpen className="size-4 shrink-0" />
        ) : (
          <Folder className="size-4 shrink-0" />
        )}
        <span className="truncate">{label}</span>
      </button>
      {trailing}
    </div>
  )
}

/** Disclosure list of the library's folders: one component for the page and for the move dialog. */
export function MediaFolderTree({ folders, selectedFolderId, onSelect, allFiles, disabledIds, organize }: MediaFolderTreeProps) {
  const { t } = useTranslation()
  const tree = useMemo(() => buildMediaFolderTree(folders), [folders])
  const ancestorIds = useMemo(
    () => mediaFolderPath(folders, selectedFolderId).map((segment) => segment.id),
    [folders, selectedFolderId],
  )
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(ancestorIds))
  const ancestorKey = ancestorIds.join("/")

  // Navigating deeper (breadcrumb, folder entry) opens the path to the new folder.
  useEffect(() => {
    setExpanded((current) => new Set([...current, ...ancestorIds]))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ancestorKey stands for ancestorIds
  }, [ancestorKey])

  const toggle = (folderId: string) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (!next.delete(folderId)) next.add(folderId)
      return next
    })

  const renderNode = (node: MediaFolderNode, depth: number) => {
    const { folder, children } = node
    const isOpen = expanded.has(folder.id)
    const isEmpty = folder.fileCount === 0 && children.length === 0
    return (
      <li key={folder.id}>
        <TreeRow
          selected={selectedFolderId === folder.id}
          disabled={disabledIds?.has(folder.id) ?? false}
          depth={depth}
          label={folder.name}
          onSelect={() => onSelect(folder.id)}
          onDropKeys={organize ? (keys) => organize.onDropFiles(keys, folder.id) : undefined}
          leading={
            children.length > 0 ? (
              <button
                type="button"
                aria-expanded={isOpen}
                aria-label={t(isOpen ? "mediaLibrary.tree.collapse" : "mediaLibrary.tree.expand", { name: folder.name })}
                onClick={() => toggle(folder.id)}
                className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted-foreground hover:bg-muted-strong"
              >
                <ArrowRight2 className={cn("size-3.5 transition-transform", isOpen && "rotate-90")} />
              </button>
            ) : (
              <span className="size-6 shrink-0" aria-hidden />
            )
          }
          trailing={
            organize && (
              <MediaItemMenu
                className="opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                onRename={() => organize.onRename(folder)}
                onMove={() => organize.onMove(folder)}
                onDelete={() => organize.onDelete(folder)}
                deleteDisabledReason={isEmpty ? undefined : t("mediaLibrary.folder.notEmpty")}
              />
            )
          }
        />
        {isOpen && children.length > 0 && <ul>{children.map((child) => renderNode(child, depth + 1))}</ul>}
      </li>
    )
  }

  return (
    <nav aria-label={t("mediaLibrary.tree.label")}>
      <ul>
        {allFiles && (
          <li>
            <TreeRow
              selected={allFiles.selected}
              disabled={false}
              depth={0}
              label={t("mediaLibrary.tree.allFiles")}
              onSelect={allFiles.onSelect}
              icon={FolderFiles}
              leading={<span className="size-6 shrink-0" aria-hidden />}
            />
          </li>
        )}
        <li>
          <TreeRow
            selected={selectedFolderId === null && !allFiles?.selected}
            disabled={false}
            depth={0}
            label={t("mediaLibrary.tree.root")}
            onSelect={() => onSelect(null)}
            onDropKeys={organize ? (keys) => organize.onDropFiles(keys, null) : undefined}
            leading={<span className="size-6 shrink-0" aria-hidden />}
          />
        </li>
        {tree.map((node) => renderNode(node, 0))}
      </ul>
    </nav>
  )
}
