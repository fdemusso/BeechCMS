// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import type { MediaFolder } from "@beechcms/core"
import { ArrowRight2, Folder, FolderOpen } from "@/components/icons"
import { cn } from "@/lib/utils"
import { buildMediaFolderTree, mediaFolderPath, type MediaFolderNode } from "../lib/folder-tree"

export interface MediaFolderTreeProps {
  readonly folders: readonly MediaFolder[]
  readonly selectedFolderId: string | null
  readonly onSelect: (folderId: string | null) => void
  /** Folders that cannot be chosen: the moved folder and its descendants. */
  readonly disabledIds?: ReadonlySet<string>
}

interface RowProps {
  readonly selected: boolean
  readonly disabled: boolean
  readonly depth: number
  readonly label: string
  readonly onSelect: () => void
  readonly leading: React.ReactNode
}

function TreeRow({ selected, disabled, depth, label, onSelect, leading }: RowProps) {
  return (
    <div
      style={{ paddingLeft: depth * 12 }}
      className={cn("group flex items-center gap-1 rounded-control pr-1 hover:bg-muted/50", selected && "bg-muted")}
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
        {selected ? <FolderOpen className="size-4 shrink-0" /> : <Folder className="size-4 shrink-0" />}
        <span className="truncate">{label}</span>
      </button>
    </div>
  )
}

/** Disclosure list of the library's folders, for choosing a destination in the move dialog. */
export function MediaFolderTree({ folders, selectedFolderId, onSelect, disabledIds }: MediaFolderTreeProps) {
  const { t } = useTranslation()
  const tree = useMemo(() => buildMediaFolderTree(folders), [folders])
  const ancestorIds = useMemo(
    () => mediaFolderPath(folders, selectedFolderId).map((segment) => segment.id),
    [folders, selectedFolderId],
  )
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(ancestorIds))
  const ancestorKey = ancestorIds.join("/")

  // Choosing a deeper folder opens the path to it.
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
    return (
      <li key={folder.id}>
        <TreeRow
          selected={selectedFolderId === folder.id}
          disabled={disabledIds?.has(folder.id) ?? false}
          depth={depth}
          label={folder.name}
          onSelect={() => onSelect(folder.id)}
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
        />
        {isOpen && children.length > 0 && <ul>{children.map((child) => renderNode(child, depth + 1))}</ul>}
      </li>
    )
  }

  return (
    <nav aria-label={t("mediaLibrary.tree.label")}>
      <ul>
        <li>
          <TreeRow
            selected={selectedFolderId === null}
            disabled={false}
            depth={0}
            label={t("mediaLibrary.tree.root")}
            onSelect={() => onSelect(null)}
            leading={<span className="size-6 shrink-0" aria-hidden />}
          />
        </li>
        {tree.map((node) => renderNode(node, 0))}
      </ul>
    </nav>
  )
}
