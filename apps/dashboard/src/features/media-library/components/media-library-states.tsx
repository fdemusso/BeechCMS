// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/small-cta"
import { Skeleton } from "@/components/ui/skeleton"
import { UploadFilesButton } from "./upload-files-button"

const TREE_SKELETON_KEYS = ["a", "b", "c", "d", "e"] as const
const GRID_SKELETON_KEYS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"] as const
const LIST_SKELETON_KEYS = GRID_SKELETON_KEYS.slice(0, 8)

export function MediaTreeSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {TREE_SKELETON_KEYS.map((key) => (
        <Skeleton key={key} className="h-8 w-full" />
      ))}
    </div>
  )
}

export function MediaContentSkeleton({ view }: { readonly view: "grid" | "list" }) {
  if (view === "list") {
    return (
      <div className="flex flex-col gap-2">
        {LIST_SKELETON_KEYS.map((key) => (
          <Skeleton key={key} className="h-10 w-full" />
        ))}
      </div>
    )
  }
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))" }}>
      {GRID_SKELETON_KEYS.map((key) => (
        <Skeleton key={key} className="aspect-square w-full rounded-lg" />
      ))}
    </div>
  )
}

/** The page's and the browser's answer to a missing media:read. */
export function MediaLibraryDenied() {
  const { t } = useTranslation()
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{t("mediaLibrary.page.denied.title")}</EmptyTitle>
        <EmptyDescription>{t("mediaLibrary.page.denied.description")}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

interface MediaLibraryEmptyProps {
  readonly kind: "library" | "folder" | "unused" | "noMatch"
  /** Present when the viewer may upload: the empty state then offers the upload button. */
  readonly onUploadFiles?: (files: readonly File[]) => void
  /** The unused state offers this instead of the upload button: it leaves the unused view. */
  readonly onShowAll?: () => void
}

export function MediaLibraryEmpty({ kind, onUploadFiles, onShowAll }: MediaLibraryEmptyProps) {
  const { t } = useTranslation()
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{t(`mediaLibrary.empty.${kind}.title`)}</EmptyTitle>
        <EmptyDescription>{t(`mediaLibrary.empty.${kind}.description`)}</EmptyDescription>
      </EmptyHeader>
      {kind === "unused" && onShowAll && (
        <EmptyContent>
          <Button variant="ghost" onClick={onShowAll}>
            {t("mediaLibrary.empty.unused.showAll")}
          </Button>
        </EmptyContent>
      )}
      {kind !== "unused" && onUploadFiles && (
        <EmptyContent>
          <UploadFilesButton variant="outline" onFiles={onUploadFiles} />
        </EmptyContent>
      )}
    </Empty>
  )
}

export function MediaNoResults({ onClear }: { readonly onClear: () => void }) {
  const { t } = useTranslation()
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{t("mediaLibrary.empty.results.title")}</EmptyTitle>
        <EmptyDescription>{t("mediaLibrary.empty.results.description")}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="ghost" onClick={onClear}>
          {t("mediaLibrary.empty.results.clear")}
        </Button>
      </EmptyContent>
    </Empty>
  )
}

export function MediaFolderGone({ onOpenRoot }: { readonly onOpenRoot: () => void }) {
  const { t } = useTranslation()
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{t("mediaLibrary.error.folderGone.title")}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={onOpenRoot}>
          {t("mediaLibrary.error.folderGone.action")}
        </Button>
      </EmptyContent>
    </Empty>
  )
}

export function MediaFilesError({ onRetry }: { readonly onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{t("mediaLibrary.error.files")}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      </EmptyContent>
    </Empty>
  )
}

export function MediaUsageUnavailable({ onRetry }: { readonly onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{t("mediaLibrary.error.usageUnavailable")}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="ghost" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      </EmptyContent>
    </Empty>
  )
}
