// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { compareText } from "@/lib/locale"
import { Fragment } from "react"
import { useTranslation } from "react-i18next"
import type { MediaFolder } from "@beechcms/core"
import { ArrowRight2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage } from "@/components/ui/breadcrumb"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { useMediaKeysDropTarget } from "../hooks/use-media-keys-drop-target"
import { mediaFolderPath } from "../lib/folder-tree"

export interface MediaLibraryBreadcrumbProps {
  readonly folders: readonly MediaFolder[]
  readonly folderId: string | null
  /** A search, type or unused filter spans every folder, so the path gives way to the scope line. */
  readonly filtered: boolean
  /** The All files view with nothing else on top: one current crumb, "All files", instead of a path. */
  readonly allFiles: boolean
  readonly onNavigate: (folderId: string | null) => void
  /** Present for viewers holding media:organize: a crumb then accepts files dropped on it. */
  readonly onDropKeys?: (keys: readonly string[], folderId: string | null) => void
}

const byName = (a: MediaFolder, b: MediaFolder) => compareText(a.name, b.name, { sensitivity: "base" })

/** A crumb that leads somewhere: it navigates, and takes files dropped on it. */
function CrumbLink({
  label,
  onNavigate,
  onDropKeys,
}: {
  readonly label: string
  readonly onNavigate: () => void
  readonly onDropKeys?: (keys: readonly string[]) => void
}) {
  const drop = useMediaKeysDropTarget(onDropKeys)
  return (
    <BreadcrumbLink asChild>
      <button
        type="button"
        onClick={onNavigate}
        {...drop.handlers}
        className={cn("cursor-pointer rounded-control px-1.5 py-0.5", drop.isOver && "bg-muted-strong")}
      >
        {label}
      </button>
    </BreadcrumbLink>
  )
}

/** The separator after a crumb: it opens that folder's subfolders, so the path is also a way down. */
function SubfoldersMenu({
  parentName,
  subfolders,
  onNavigate,
}: {
  readonly parentName: string
  readonly subfolders: readonly MediaFolder[]
  readonly onNavigate: (folderId: string) => void
}) {
  const { t } = useTranslation()
  return (
    <BreadcrumbItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={t("mediaLibrary.nav.subfolders", { name: parentName })}
          >
            <ArrowRight2 className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56 p-0">
          <ScrollArea className="max-h-72">
            <div className="p-1 pr-3">
              {subfolders.map((child) => (
                <DropdownMenuItem key={child.id} onSelect={() => onNavigate(child.id)}>
                  <span className="truncate">{child.name}</span>
                </DropdownMenuItem>
              ))}
            </div>
          </ScrollArea>
        </DropdownMenuContent>
      </DropdownMenu>
    </BreadcrumbItem>
  )
}

export function MediaLibraryBreadcrumb({ folders, folderId, filtered, allFiles, onNavigate, onDropKeys }: MediaLibraryBreadcrumbProps) {
  const { t } = useTranslation()

  if (allFiles) {
    return (
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbPage className="font-medium">{t("mediaLibrary.tree.allFiles")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
    )
  }

  if (filtered) return <p className="text-sm text-muted-foreground">{t("mediaLibrary.search.scope")}</p>

  const path = mediaFolderPath(folders, folderId)
  const crumbs: { id: string | null; name: string }[] = [
    { id: null, name: t("mediaLibrary.tree.root") },
    ...path.map((segment) => ({ id: segment.id, name: segment.name })),
  ]
  const childrenOf = (id: string | null) => folders.filter((folder) => folder.parentId === id).sort(byName)

  return (
    <Breadcrumb>
      <BreadcrumbList className="gap-0.5 sm:gap-0.5">
        {crumbs.map((crumb, index) => {
          const isCurrent = index === crumbs.length - 1
          return (
            <Fragment key={crumb.id ?? "root"}>
              <BreadcrumbItem>
                {isCurrent ? (
                  <BreadcrumbPage className="px-1.5 py-0.5 font-medium">{crumb.name}</BreadcrumbPage>
                ) : (
                  <CrumbLink
                    label={crumb.name}
                    onNavigate={() => onNavigate(crumb.id)}
                    onDropKeys={onDropKeys && ((keys) => onDropKeys(keys, crumb.id))}
                  />
                )}
              </BreadcrumbItem>
              {!isCurrent && <SubfoldersMenu parentName={crumb.name} subfolders={childrenOf(crumb.id)} onNavigate={onNavigate} />}
            </Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
