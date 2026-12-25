// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import type { MediaFolder } from "@beechcms/core"
import { ChevronDown, Folder, FolderFiles } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { buildMediaFolderTree, type MediaFolderNode } from "../lib/folder-tree"

export interface MediaFolderPickerProps {
  readonly folders: readonly MediaFolder[]
  readonly folderId: string | null
  /** The All files view is the current location. */
  readonly allFiles: boolean
  readonly onOpenFolder: (folderId: string | null) => void
  readonly onOpenAllFiles: () => void
}

interface FolderEntry {
  readonly folder: MediaFolder
  /** Names of the ancestors, root first; empty for a top-level folder. */
  readonly parents: readonly string[]
}

/** Every folder, depth first, so a folder sits right under its parent. */
function flattenFolders(nodes: readonly MediaFolderNode[], parents: readonly string[] = []): FolderEntry[] {
  return nodes.flatMap((node) => [
    { folder: node.folder, parents },
    ...flattenFolders(node.children, [...parents, node.folder.name]),
  ])
}

/** Jump to any folder from anywhere: a search over full paths, in place of a permanent tree. */
export function MediaFolderPicker({ folders, folderId, allFiles, onOpenFolder, onOpenAllFiles }: MediaFolderPickerProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const entries = useMemo(() => flattenFolders(buildMediaFolderTree(folders)), [folders])

  const currentLabel = allFiles
    ? t("mediaLibrary.tree.allFiles")
    : folderId === null
      ? t("mediaLibrary.tree.root")
      : (folders.find((folder) => folder.id === folderId)?.name ?? t("mediaLibrary.tree.root"))

  const choose = (action: () => void) => {
    setOpen(false)
    action()
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="max-w-52 gap-2 px-3" aria-label={t("mediaLibrary.nav.jump")}>
          <Folder className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{currentLabel}</span>
          <ChevronDown className="ml-1 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <Command>
          <CommandInput placeholder={t("mediaLibrary.nav.search")} aria-label={t("mediaLibrary.nav.search")} />
          {/* The list itself hides its bar; the ScrollArea owns scrolling so the themed one shows. */}
          <ScrollArea className="max-h-72">
          <CommandList className="max-h-none overflow-visible p-1.5 pr-3">
            <CommandEmpty>{t("mediaLibrary.nav.none")}</CommandEmpty>
            <CommandItem value={t("mediaLibrary.tree.allFiles")} data-checked={allFiles} onSelect={() => choose(onOpenAllFiles)}>
              <FolderFiles className="size-4" />
              {t("mediaLibrary.tree.allFiles")}
            </CommandItem>
            <CommandItem
              value={t("mediaLibrary.tree.root")}
              data-checked={!allFiles && folderId === null}
              onSelect={() => choose(() => onOpenFolder(null))}
            >
              <Folder className="size-4" />
              {t("mediaLibrary.tree.root")}
            </CommandItem>
            {entries.map(({ folder, parents }) => (
              <CommandItem
                key={folder.id}
                value={[...parents, folder.name].join(" / ")}
                keywords={[folder.id]}
                data-checked={!allFiles && folderId === folder.id}
                onSelect={() => choose(() => onOpenFolder(folder.id))}
              >
                <Folder className="size-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block truncate">{folder.name}</span>
                  {parents.length > 0 && <span className="block truncate text-xs text-muted-foreground">{parents.join(" / ")}</span>}
                </span>
              </CommandItem>
            ))}
          </CommandList>
          </ScrollArea>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
