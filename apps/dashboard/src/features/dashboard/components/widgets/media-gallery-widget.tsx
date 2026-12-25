// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import {
  MEDIA_LIBRARY_ALL_FOLDERS,
  MEDIA_LIBRARY_ERRORS,
  type MediaFilesDeleteResponse,
  type MediaLibraryFile,
  type MediaLibraryFilesResponse,
} from "@beechcms/core"
import { Images, Trash2 } from '@/components/icons'
import { rpc } from "@/lib/rpc"
import { isApiError } from "@/lib/http/api-error"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { usePermissions } from "@/features/shared"
import { cn } from "@/lib/utils"
import { WidgetEmpty } from "./_parts/widget-empty"
import { WidgetError } from "./_parts/widget-error"

export interface MediaGalleryWidgetProps {
  /** Ignored: media belongs to no seed. Kept because stored layouts and core's default layout carry it. */
  readonly seedSlug?: string
  readonly variant?: "grid" | "unused"
  readonly onOpen?: (key: string) => void
}

/** Files shown per tab. */
const WIDGET_FILE_LIMIT = "12"

const SKELETON_ITEMS = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"] as const

function MediaGalleryLoading() {
  return (
    <div className="grid grid-cols-4 gap-2">
      {SKELETON_ITEMS.map((key) => (
        <Skeleton key={key} className="aspect-square rounded-control animate-pulse" />
      ))}
    </div>
  )
}

interface MediaGridProps {
  readonly items: readonly MediaLibraryFile[]
  readonly onOpen?: (key: string) => void
  readonly emptyTitle: string
  readonly emptyDesc: string
}

function MediaGrid({
  items,
  onOpen,
  emptyTitle,
  emptyDesc,
}: MediaGridProps) {
  if (items.length === 0) {
    return (
      <WidgetEmpty
        icon={Images}
        title={emptyTitle}
        description={emptyDesc}
      />
    )
  }

  return (
    <div className="grid grid-cols-4 gap-2">
      {items.map((item) => {
        const isImage = item.mimeType.startsWith("image/")

        return (
          <button
            key={item.key}
            type="button"
            className="group relative aspect-square overflow-hidden rounded-lg bg-muted/50 border border-border/50 cursor-pointer transition-all hover:ring-2 hover:ring-primary/20 p-0 text-left w-full h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            onClick={() => onOpen?.(item.key)}
          >
            {isImage ? (
              <img
                src={item.url}
                alt={item.name}
                className="h-full w-full object-cover transition-transform group-hover:scale-110"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Images className="size-6 text-muted-foreground/30" />
              </div>
            )}
            <div /* design-ok: legibility gradient over a user image */ className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-2 pt-6 opacity-0 group-hover:opacity-100 transition-opacity">
              <p /* design-ok: text on the image gradient above */ className="text-xs text-white font-medium truncate">{item.name}</p>
            </div>
          </button>
        )
      })}
    </div>
  )
}

interface UnusedGridProps {
  readonly items: readonly MediaLibraryFile[]
  readonly deletingKey?: string
  /** Absent when the viewer may not delete: the tiles then have no delete button. */
  readonly onDelete?: (file: MediaLibraryFile) => void
  readonly emptyTitle: string
  readonly emptyDesc: string
}

function UnusedGrid({
  items,
  deletingKey,
  onDelete,
  emptyTitle,
  emptyDesc,
}: UnusedGridProps) {
  const { t } = useTranslation()

  if (items.length === 0) {
    return (
      <WidgetEmpty
        icon={Images}
        title={emptyTitle}
        description={emptyDesc}
      />
    )
  }

  return (
    <div className="grid grid-cols-4 gap-2">
      {items.map((item) => {
        const isImage = item.mimeType.startsWith("image/")
        const isDeleting = deletingKey === item.key

        return (
          <div
            key={item.key}
            className={cn(
              "group relative aspect-square overflow-hidden rounded-lg bg-muted/50 border border-border/50 transition-all hover:ring-2 hover:ring-primary/20",
              isDeleting && "opacity-50 grayscale pointer-events-none"
            )}
          >
            {isImage ? (
              <img
                src={item.url}
                alt={item.name}
                className="h-full w-full object-cover transition-transform group-hover:scale-110"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Images className="size-6 text-muted-foreground/30" />
              </div>
            )}
            <div /* design-ok: legibility gradient over a user image */ className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-2 pt-6 opacity-0 group-hover:opacity-100 transition-opacity">
              <p /* design-ok: text on the image gradient above */ className="text-xs text-white font-medium truncate mb-1.5">{item.name}</p>
              {onDelete && (
                <Button
                  variant="destructive"
                  size="sm"
                  className="h-6 w-full text-xs gap-1 px-1.5"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDelete(item)
                  }}
                >
                  <Trash2 className="size-3" /> {t("common.action.delete")}
                </Button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function MediaGalleryWidget({ variant: initialVariant = "grid", onOpen }: Readonly<MediaGalleryWidgetProps>) {
  const [variant, setVariant] = useState(initialVariant)
  const [fileToDelete, setFileToDelete] = useState<MediaLibraryFile | null>(null)
  const { t } = useTranslation()
  const { canGlobally } = usePermissions()
  const queryClient = useQueryClient()
  const canDelete = canGlobally("media:delete") || canGlobally("media:delete_any")

  const mediaQuery = useQuery({
    queryKey: ["widget", "media-gallery", "all"],
    queryFn: async (): Promise<readonly MediaLibraryFile[]> => {
      const response = await rpc.api["media-library"].files.$get({
        query: { folder: MEDIA_LIBRARY_ALL_FOLDERS, sort: "date", order: "desc", limit: WIDGET_FILE_LIMIT },
      })
      return ((await response.json()) as MediaLibraryFilesResponse).items
    },
    staleTime: 3 * 60 * 1000,
    enabled: variant === "grid",
  })

  const unusedQuery = useQuery({
    queryKey: ["widget", "media-gallery", "unused"],
    queryFn: async (): Promise<readonly MediaLibraryFile[]> => {
      const response = await rpc.api["media-library"].files.$get({
        query: { unused: "true", sort: "date", order: "desc", limit: WIDGET_FILE_LIMIT },
      })
      return ((await response.json()) as MediaLibraryFilesResponse).items
    },
    staleTime: 0,
    enabled: variant === "unused",
  })

  const deleteMutation = useMutation({
    mutationFn: async (file: MediaLibraryFile): Promise<MediaFilesDeleteResponse> => {
      const response = await rpc.api["media-library"].files.delete.$post({ json: { keys: [file.key], confirmUsage: null } })
      return (await response.json()) as MediaFilesDeleteResponse
    },
    onSuccess: (result, file) => {
      if (result.deleted.includes(file.key)) toast.success(t("dashboard.widgets.mediaGallery.deleted", { name: file.name }))
      else toast.error(t("dashboard.widgets.mediaGallery.deleteFailed"))
    },
    onError: (error, file) => {
      // Used since the list was read: forcing belongs to the library's dialog.
      if (isApiError(error) && error.data?.error === MEDIA_LIBRARY_ERRORS.FILE_IN_USE) {
        toast.error(t("dashboard.widgets.mediaGallery.inUse", { name: file.name }))
      } else {
        toast.error(t("dashboard.widgets.mediaGallery.deleteFailed"))
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["widget", "media-gallery"] }),
  })

  const isLoading = variant === "grid" ? mediaQuery.isLoading : unusedQuery.isLoading
  const isError = variant === "grid" ? mediaQuery.isError : unusedQuery.isError
  const refetch = variant === "grid" ? mediaQuery.refetch : unusedQuery.refetch

  const renderContent = () => {
    if (isLoading) {
      return <MediaGalleryLoading />
    }

    if (isError) {
      return <WidgetError onRetry={() => refetch()} />
    }

    if (variant === "grid") {
      return (
        <MediaGrid
          items={mediaQuery.data ?? []}
          onOpen={onOpen}
          emptyTitle={t("dashboard.widgets.mediaGallery.empty.title")}
          emptyDesc={t("dashboard.widgets.mediaGallery.emptyDesc")}
        />
      )
    }

    return (
      <UnusedGrid
        items={unusedQuery.data ?? []}
        deletingKey={deleteMutation.isPending ? deleteMutation.variables.key : undefined}
        onDelete={canDelete ? setFileToDelete : undefined}
        emptyTitle={t("dashboard.widgets.mediaGallery.allInUse.title")}
        emptyDesc={t("dashboard.widgets.mediaGallery.allInUseDesc")}
      />
    )
  }

  return (
    <div className="h-full w-full flex flex-col rounded-lg border border-border bg-background/50 backdrop-blur-sm shadow-sm dark:bg-card/40 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-border/40 shrink-0">
        <h3 className="font-heading text-sm font-bold text-foreground flex items-center gap-2">
          <Images className="size-4 text-muted-foreground" />
          {t("dashboard.widgets.mediaGallery.title")}
        </h3>
        <div className="flex items-center gap-0.5 bg-muted/50 p-0.5 rounded-control border border-border/50">
          <Button
            variant={variant === "grid" ? "secondary" : "ghost"}
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setVariant("grid")}
          >
            {t("dashboard.widgets.mediaGallery.all")}
          </Button>
          <Button
            variant={variant === "unused" ? "secondary" : "ghost"}
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setVariant("unused")}
          >
            {t("dashboard.widgets.mediaGallery.unused")}
          </Button>
        </div>
      </div>

      <div className="flex-1 p-3 overflow-y-auto min-h-0">
        {renderContent()}
      </div>

      <ConfirmDialog
        open={fileToDelete !== null}
        onOpenChange={(open) => { if (!open) setFileToDelete(null) }}
        title={t("dashboard.widgets.mediaGallery.deleteConfirm.title", { name: fileToDelete?.name ?? "" })}
        description={t("dashboard.widgets.mediaGallery.deleteConfirmDesc")}
        confirmVariant="destructive"
        onConfirm={() => {
          if (fileToDelete) deleteMutation.mutate(fileToDelete)
          setFileToDelete(null)
        }}
      />
    </div>
  )
}
