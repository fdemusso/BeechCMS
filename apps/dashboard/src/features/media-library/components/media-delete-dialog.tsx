// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useTranslation } from "react-i18next"
import { MEDIA_LIBRARY_ERRORS, type MediaFilesInUseResponse, type MediaLibraryFile } from "@beechcms/core"
import { AlertTriangle, Loader } from "@/components/icons"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useDeleteMediaFiles } from "../hooks/use-media-library"
import { mediaErrorCode, readInUseRefusal, readRefusedKeys } from "../lib/media-error"
import { MediaUsageList } from "./media-usage-list"

export interface MediaDeleteDialogProps {
  /** 1..MEDIA_BULK_LIMIT files, all deletable by the viewer as far as the client knows. */
  readonly files: readonly MediaLibraryFile[]
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** After a request that deleted at least one file. `failedKeys` are still tracked and can be retried. */
  readonly onDeleted: (result: { readonly deleted: readonly string[]; readonly failedKeys: readonly string[] }) => void
}

type Step =
  | { readonly kind: "confirm" }
  | { readonly kind: "inUse"; readonly refusal: MediaFilesInUseResponse; readonly usageChanged: boolean }
  | { readonly kind: "refused"; readonly messageKey: string; readonly keys: readonly string[] }
  | { readonly kind: "failed"; readonly messageKey: string }

/**
 * Deletes files through the server's one checked path. The dialog stays open across the steps: confirm, in use
 * (the server's fresh usage and a token to acknowledge it), refused, failed. Only an explicit click sends a request.
 */
export function MediaDeleteDialog({ files, open, onOpenChange, onDeleted }: MediaDeleteDialogProps) {
  const { t } = useTranslation()
  const deleteFiles = useDeleteMediaFiles()
  const [step, setStep] = useState<Step>({ kind: "confirm" })
  const [lastConfirmUsage, setLastConfirmUsage] = useState<string | null>(null)
  const keys = files.map((file) => file.key)
  const nameOf = (key: string) => files.find((file) => file.key === key)?.name ?? key

  const send = async (confirmUsage: string | null) => {
    setLastConfirmUsage(confirmUsage)
    try {
      const result = await deleteFiles.mutateAsync({ keys, confirmUsage })
      const failedKeys = result.failed.filter((failure) => failure.reason !== "not_tracked").map((failure) => failure.key)
      onDeleted({ deleted: result.deleted, failedKeys })
      onOpenChange(false)
    } catch (error) {
      const refusal = readInUseRefusal(error)
      const code = mediaErrorCode(error)
      if (refusal) setStep({ kind: "inUse", refusal, usageChanged: confirmUsage !== null })
      else if (code === MEDIA_LIBRARY_ERRORS.DELETE_FORBIDDEN) {
        setStep({ kind: "refused", messageKey: "mediaLibrary.delete.forbidden", keys: readRefusedKeys(error) })
      } else if (code === MEDIA_LIBRARY_ERRORS.FILE_NOT_FOUND) {
        setStep({ kind: "refused", messageKey: "mediaLibrary.errors.filesGone", keys: readRefusedKeys(error) })
      } else if (code === MEDIA_LIBRARY_ERRORS.USAGE_UNAVAILABLE) {
        setStep({ kind: "failed", messageKey: "mediaLibrary.delete.unavailable" })
      } else setStep({ kind: "failed", messageKey: "mediaLibrary.errors.failed" })
    }
  }

  const pending = deleteFiles.isPending
  const title =
    step.kind === "inUse"
      ? t("mediaLibrary.delete.inUseTitle", { count: step.refusal.files.length, name: nameOf(step.refusal.files[0].key) })
      : files.length === 1
        ? t("mediaLibrary.delete.title", { name: files[0].name })
        : t("mediaLibrary.delete.titleMany", { count: files.length })

  /** The one sentence under the title: what happens, or what went wrong. */
  const renderDescription = () => {
    switch (step.kind) {
      case "confirm":
        return <AlertDialogDescription>{t("mediaLibrary.delete.permanent", { count: files.length })}</AlertDialogDescription>
      case "inUse":
        return (
          <AlertDialogDescription>
            {t("mediaLibrary.delete.consequence", { count: step.refusal.files.length })}
          </AlertDialogDescription>
        )
      case "refused":
      case "failed":
        return <AlertDialogDescription className="text-status-danger-foreground">{t(step.messageKey)}</AlertDialogDescription>
    }
  }

  const renderDetails = () => {
    if (step.kind === "refused" && step.keys.length > 0) {
      return (
        <ul className="flex flex-col gap-1 text-sm font-medium">
          {step.keys.map((key) => (
            <li key={key} className="truncate">
              {nameOf(key)}
            </li>
          ))}
        </ul>
      )
    }
    if (step.kind !== "inUse") return null
    const reports = step.refusal.files
    return (
      <>
        {step.usageChanged && (
          <p className="flex items-center gap-2 rounded-control bg-status-warning-soft px-3 py-2 text-sm text-status-warning-foreground">
            <AlertTriangle className="size-4 shrink-0" />
            {t("mediaLibrary.delete.usageChanged")}
          </p>
        )}
        <ScrollArea className="max-h-[50vh]">
          <div className="flex flex-col gap-4">
            {reports.map((report) => (
              <section key={report.key} className="flex min-w-0 flex-col gap-2">
                {/* One file is already named by the title. */}
                <p className={reports.length === 1 ? "text-xs font-medium text-muted-foreground" : "truncate text-sm font-medium"}>
                  {reports.length === 1 ? t("mediaLibrary.details.usedBy") : nameOf(report.key)}
                </p>
                <MediaUsageList report={report} onNavigate={() => onOpenChange(false)} variant="boxed" />
              </section>
            ))}
          </div>
        </ScrollArea>
      </>
    )
  }

  const renderAction = () => {
    switch (step.kind) {
      case "confirm":
        return (
          <Button variant="destructive" disabled={pending} onClick={() => void send(null)}>
            {pending && <Loader className="size-4 animate-spin" />}
            {t("common.action.delete")}
          </Button>
        )
      case "inUse":
        return (
          <Button variant="destructive" disabled={pending} onClick={() => void send(step.refusal.usageToken)}>
            {pending && <Loader className="size-4 animate-spin" />}
            {t("mediaLibrary.delete.anyway")}
          </Button>
        )
      case "failed":
        return (
          <Button variant="outline" disabled={pending} onClick={() => void send(lastConfirmUsage)}>
            {pending && <Loader className="size-4 animate-spin" />}
            {t("common.retry")}
          </Button>
        )
      case "refused":
        return null
    }
  }

  const closeLabel = step.kind === "refused" || step.kind === "failed" ? "common.action.close" : "common.action.cancel"

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-xl font-bold break-words">{title}</AlertDialogTitle>
          {renderDescription()}
        </AlertDialogHeader>
        {renderDetails()}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t(closeLabel)}</AlertDialogCancel>
          {renderAction()}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
