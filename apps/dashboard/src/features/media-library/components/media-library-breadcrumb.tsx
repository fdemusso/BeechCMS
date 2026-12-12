// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Fragment } from "react"
import { useTranslation } from "react-i18next"
import type { MediaFolder } from "@beechcms/core"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { mediaFolderPath } from "../lib/folder-tree"

export interface MediaLibraryBreadcrumbProps {
  readonly folders: readonly MediaFolder[]
  readonly folderId: string | null
  /** A search, type or unused filter spans every folder, so the path gives way to the scope line. */
  readonly filtered: boolean
  /** The All files view with nothing else on top: one current crumb, "All files", instead of a path. */
  readonly allFiles: boolean
  readonly onNavigate: (folderId: string | null) => void
}

export function MediaLibraryBreadcrumb({ folders, folderId, filtered, allFiles, onNavigate }: MediaLibraryBreadcrumbProps) {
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
  const rootLabel = t("mediaLibrary.tree.root")

  return (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          {path.length === 0 ? (
            <BreadcrumbPage className="font-medium">{rootLabel}</BreadcrumbPage>
          ) : (
            <BreadcrumbLink asChild>
              <button type="button" onClick={() => onNavigate(null)} className="cursor-pointer">
                {rootLabel}
              </button>
            </BreadcrumbLink>
          )}
        </BreadcrumbItem>
        {path.map((segment, index) => (
          <Fragment key={segment.id}>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              {index === path.length - 1 ? (
                <BreadcrumbPage className="font-medium">{segment.name}</BreadcrumbPage>
              ) : (
                <BreadcrumbLink asChild>
                  <button type="button" onClick={() => onNavigate(segment.id)} className="cursor-pointer">
                    {segment.name}
                  </button>
                </BreadcrumbLink>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
