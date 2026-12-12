// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { X } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import type { MediaUploadItem, MediaUploadQueue } from "../hooks/use-media-upload-queue"

const FAILURE_KEYS = {
  empty: "empty",
  type_not_allowed: "typeNotAllowed",
  not_accepted: "notAccepted",
  too_large: "tooLarge",
  content_refused: "contentRefused",
  folder_gone: "folderGone",
  storage: "storage",
  unknown: "unknown",
} as const

function UploadRow({ item, onDismiss }: { readonly item: MediaUploadItem; readonly onDismiss: () => void }) {
  const { t } = useTranslation()
  const finished = item.status === "done" || item.status === "failed"

  return (
    <li className="flex flex-col gap-1.5 px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.fileName}</span>
        <span
          className={cn(
            "flex shrink-0 items-center gap-2 text-xs",
            item.status === "failed" ? "text-status-danger-foreground" : "text-muted-foreground",
          )}
        >
          {(item.status === "done" || item.status === "failed") && (
            // The dot never carries the status alone: its text sits beside it.
            <span className={cn("size-[7px] rounded-full", item.status === "done" ? "bg-status-live" : "bg-status-danger")} />
          )}
          {item.status === "failed" && item.failure !== null
            ? t(`mediaLibrary.upload.failure.${FAILURE_KEYS[item.failure]}`)
            : t(`mediaLibrary.upload.status.${item.status}`)}
        </span>
        {finished && (
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={t("mediaLibrary.upload.dismiss")} onClick={onDismiss}>
            <X className="size-4" />
          </Button>
        )}
      </div>
      {item.status === "uploading" && item.progress !== null && (
        <Progress value={item.progress * 100} className="bg-muted-strong" aria-label={item.fileName} />
      )}
    </li>
  )
}

export function MediaUploadPanel({ queue }: { readonly queue: MediaUploadQueue }) {
  const { t } = useTranslation()
  const hasFinished = queue.items.some((item) => item.status === "done" || item.status === "failed")

  return (
    <section className="rounded-lg border border-border bg-card">
      <header className="flex items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-sm font-medium">{t("mediaLibrary.upload.panelTitle")}</h2>
        {hasFinished && (
          <Button type="button" variant="ghost" size="sm" onClick={queue.clearFinished}>
            {t("mediaLibrary.upload.clearFinished")}
          </Button>
        )}
      </header>
      <ul className="max-h-64 divide-y divide-border overflow-y-auto">
        {queue.items.map((item) => (
          <UploadRow key={item.id} item={item} onDismiss={() => queue.dismiss(item.id)} />
        ))}
      </ul>
    </section>
  )
}
