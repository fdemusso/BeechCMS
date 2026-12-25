// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { MEDIA_LIBRARY_ERRORS, type MediaLibraryFile } from "@beechcms/core"
import { Copy, DocumentDownload, Edit, FolderMove, Trash2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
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

/** One label/value line of the details list; a long value truncates and keeps its full text as the tooltip. */
function Fact({ label, children, title }: { readonly label: string; readonly children: ReactNode; readonly title?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1 text-right font-medium" title={title}>
        {children}
      </dd>
    </div>
  )
}

/** An icon-only action: the label is the accessible name and the tooltip. */
function IconAction({
  label,
  onClick,
  destructive,
  children,
}: {
  readonly label: string
  readonly onClick: () => void
  readonly destructive?: boolean
  readonly children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          className={cn(destructive && "text-status-danger-foreground hover:text-status-danger-foreground")}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

function SectionHeading({ children, aside }: { readonly children: ReactNode; readonly aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-medium">{children}</h3>
      {aside}
    </div>
  )
}

function UsedBy({ file, onClose }: { readonly file: MediaLibraryFile; readonly onClose: () => void }) {
  const { t } = useTranslation()
  const usage = useMediaFileUsage(file.key)

  return (
    <section className="flex flex-col gap-2">
      <SectionHeading aside={usage.data && usage.data.total > 0 ? <span className="text-xs text-muted-foreground">{usage.data.total}</span> : undefined}>
        {t("mediaLibrary.details.usedBy")}
      </SectionHeading>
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
  // Read from the loaded image or video; keyed so the size of the previous file never shows on the next one.
  const [measured, setMeasured] = useState<{ key: string; width: number; height: number } | null>(null)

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
  const uploadedAt = new Date(file.createdAt * 1000).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })
  const absoluteUrl = new URL(file.url, window.location.origin).href
  const dimensions = measured?.key === file.key ? `${measured.width} × ${measured.height} px` : null

  return (
    <div className="flex flex-col gap-5 overflow-y-auto p-4 pt-0">
      <div className="overflow-hidden rounded-lg border bg-muted">
        <MediaFilePreview
          key={file.key}
          file={file}
          onDimensions={(width, height) => setMeasured({ key: file.key, width, height })}
        />
      </div>

      <div className="flex items-center gap-1">
        <Button variant="outline" size="sm" asChild>
          <a href={file.url} download={file.name} target="_blank" rel="noreferrer">
            <DocumentDownload className="size-4" />
            {t("mediaLibrary.details.download")}
          </a>
        </Button>
        <div className="ml-auto flex items-center gap-0.5">
          {onRename && (
            <IconAction label={t("mediaLibrary.actions.rename")} onClick={() => onRename(file)}>
              <Edit className="size-4" />
            </IconAction>
          )}
          {onMove && (
            <IconAction label={t("mediaLibrary.actions.moveTo")} onClick={() => onMove(file)}>
              <FolderMove className="size-4" />
            </IconAction>
          )}
          {onDelete && (
            <IconAction destructive label={t("mediaLibrary.actions.delete")} onClick={() => onDelete(file)}>
              <Trash2 className="size-4" />
            </IconAction>
          )}
        </div>
      </div>

      <section className="flex flex-col gap-1">
        <SectionHeading>{t("mediaLibrary.details.title")}</SectionHeading>
        <dl className="divide-y text-sm">
          <Fact label={t("mediaLibrary.details.facts.type")}>
            <span className="truncate">{`${t(`mediaLibrary.toolbar.type.${file.type}`)} · ${file.mimeType}`}</span>
          </Fact>
          <Fact label={t("mediaLibrary.details.facts.size")}>{formatMediaBytes(file.sizeBytes, i18n.language)}</Fact>
          {dimensions !== null && <Fact label={t("mediaLibrary.details.facts.dimensions")}>{dimensions}</Fact>}
          <Fact label={t("mediaLibrary.details.facts.uploaded")}>{uploadedAt}</Fact>
          <Fact label={t("mediaLibrary.details.facts.uploadedBy")}>{t(`mediaLibrary.details.uploader.${uploader}`)}</Fact>
          <Fact label={t("mediaLibrary.details.facts.folder")} title={folderPathLabel(file)}>
            <button
              type="button"
              onClick={() => {
                onOpenFolder(file.folderId)
                onClose()
              }}
              className="min-w-0 cursor-pointer truncate hover:underline"
            >
              {folderPathLabel(file)}
            </button>
          </Fact>
          {file.displayName !== null && (
            <Fact label={t("mediaLibrary.details.facts.originalName")} title={file.filename}>
              <span className="truncate">{file.filename}</span>
            </Fact>
          )}
          <Fact label={t("mediaLibrary.details.facts.link")} title={absoluteUrl}>
            <span className="truncate font-mono text-xs font-normal text-muted-foreground">{file.url}</span>
            <IconAction label={t("mediaLibrary.details.copyLink")} onClick={() => void copyLink()}>
              <Copy className="size-4" />
            </IconAction>
          </Fact>
        </dl>
      </section>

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
