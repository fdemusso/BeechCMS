// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { MEDIA_LIBRARY_ERRORS, type MediaLibraryFile } from "@beechcms/core"
import { Copy, DocumentDownload, Trash2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { RelativeTime } from "@/components/ui/relative-time"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { MEDIA_LIBRARY_QUERY_KEYS } from "../consts/media-library.keys"
import { useMediaDeleteAccess } from "../hooks/use-media-delete-access"
import { useMediaFileUsage } from "../hooks/use-media-library"
import { formatMediaBytes } from "../lib/media-file-display"
import { mediaErrorCode } from "../lib/media-error"
import { useFolderPathLabel } from "./media-file-grid"
import { MediaFilePreview } from "./media-file-preview"
import { MediaUsageList } from "./media-usage-list"

export interface MediaFileDetailsProps {
  /** The file shown; null = closed. */
  readonly file: MediaLibraryFile | null
  readonly onClose: () => void
  readonly onOpenFolder: (folderId: string | null) => void
  /** Present for viewers holding media:organize. */
  readonly onRename?: (file: MediaLibraryFile) => void
  readonly onMove?: (file: MediaLibraryFile) => void
  /** Present when the viewer may delete this file. */
  readonly onDelete?: (file: MediaLibraryFile) => void
}

type DetailsBodyProps = Omit<MediaFileDetailsProps, "file"> & { readonly file: MediaLibraryFile }

function Fact({ label, children }: { readonly label: string; readonly children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

function UsedBy({ file, onClose }: { readonly file: MediaLibraryFile; readonly onClose: () => void }) {
  const { t } = useTranslation()
  const usage = useMediaFileUsage(file.key)

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{t("mediaLibrary.details.usedBy")}</h3>
      {usage.isPending && (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      )}
      {usage.isError && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">{t("mediaLibrary.details.usageUnavailable")}</p>
          <Button variant="ghost" size="sm" onClick={() => void usage.refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      )}
      {usage.data && <MediaUsageList report={usage.data} onNavigate={onClose} />}
    </section>
  )
}

function DetailsBody({ file, onClose, onOpenFolder, onRename, onMove, onDelete }: DetailsBodyProps) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const { viewerId } = useMediaDeleteAccess()
  const folderPathLabel = useFolderPathLabel()
  const usage = useMediaFileUsage(file.key)
  const fileGone = mediaErrorCode(usage.error) === MEDIA_LIBRARY_ERRORS.FILE_NOT_FOUND

  // The listing still holds the file: refresh it once so it drops the file.
  useEffect(() => {
    if (fileGone) void queryClient.invalidateQueries({ queryKey: MEDIA_LIBRARY_QUERY_KEYS.all })
  }, [file.key, fileGone, queryClient])

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(file.url, window.location.origin).href)
      toast.success(t("mediaLibrary.details.copied"))
    } catch {
      toast.error(t("mediaLibrary.details.copyFailed"))
    }
  }

  if (fileGone) {
    return (
      <div className="flex flex-col items-start gap-3 p-4">
        <p className="text-sm text-status-danger-foreground">{t("mediaLibrary.errors.fileGone")}</p>
        <Button variant="outline" onClick={onClose}>
          {t("common.action.close")}
        </Button>
      </div>
    )
  }

  const uploader =
    file.uploadedBy === "" ? "unknown" : file.uploadedBy === viewerId ? "you" : "other"

  return (
    <div className="flex flex-col gap-4 overflow-y-auto p-4 pt-0">
      <MediaFilePreview key={file.key} file={file} />

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => void copyLink()}>
          <Copy className="size-4" />
          {t("mediaLibrary.details.copyLink")}
        </Button>
        <Button variant="outline" size="sm" asChild>
          <a href={file.url} download={file.name} target="_blank" rel="noreferrer">
            <DocumentDownload className="size-4" />
            {t("mediaLibrary.details.download")}
          </a>
        </Button>
        {onRename && (
          <Button variant="outline" size="sm" onClick={() => onRename(file)}>
            {t("mediaLibrary.actions.rename")}
          </Button>
        )}
        {onMove && (
          <Button variant="outline" size="sm" onClick={() => onMove(file)}>
            {t("mediaLibrary.actions.moveTo")}
          </Button>
        )}
        {onDelete && (
          <Button variant="ghost" size="sm" onClick={() => onDelete(file)}>
            <Trash2 className="size-4" />
            {t("mediaLibrary.actions.delete")}
          </Button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-3">
        <Fact label={t("mediaLibrary.details.facts.type")}>
          {`${t(`mediaLibrary.toolbar.type.${file.type}`)} · ${file.mimeType}`}
        </Fact>
        <Fact label={t("mediaLibrary.details.facts.size")}>{formatMediaBytes(file.sizeBytes, i18n.language)}</Fact>
        <Fact label={t("mediaLibrary.details.facts.uploaded")}>
          <RelativeTime value={file.createdAt} />
        </Fact>
        <Fact label={t("mediaLibrary.details.facts.uploadedBy")}>{t(`mediaLibrary.details.uploader.${uploader}`)}</Fact>
        <Fact label={t("mediaLibrary.details.facts.folder")}>
          <button
            type="button"
            onClick={() => {
              onOpenFolder(file.folderId)
              onClose()
            }}
            className="cursor-pointer text-left font-medium hover:underline"
          >
            {folderPathLabel(file)}
          </button>
        </Fact>
        {file.displayName !== null && <Fact label={t("mediaLibrary.details.facts.originalName")}>{file.filename}</Fact>}
      </dl>

      <UsedBy file={file} onClose={onClose} />
    </div>
  )
}

/** The side panel of one file: preview, actions, facts and where it is used. */
export function MediaFileDetails({ file, onClose, ...actions }: MediaFileDetailsProps) {
  return (
    <Sheet open={file !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full p-0 sm:max-w-md" aria-describedby={undefined}>
        {file && (
          <>
            <SheetHeader>
              <SheetTitle className="truncate pr-8 font-heading text-xl font-bold">{file.name}</SheetTitle>
            </SheetHeader>
            <DetailsBody file={file} onClose={onClose} {...actions} />
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
