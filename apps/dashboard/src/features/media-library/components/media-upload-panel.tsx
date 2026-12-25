// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { Collapsible as CollapsiblePrimitive } from "radix-ui"
import { ChevronDown, X } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import { Progress } from "@/components/ui/progress"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import type { MediaUploadItem, MediaUploadQueue } from "../hooks/use-media-upload-queue"

export interface MediaUploadPanelProps {
  readonly queue: MediaUploadQueue
  /** `page` docks to the window's corner; `dialog` to the corner of the nearest positioned parent, inside the dialog. */
  readonly placement: "page" | "dialog"
}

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

/** Distance between the panel and the window's edge, and between the panel and the toasts above it. */
const PAGE_GAP_PX = 16

const isFinished = (item: MediaUploadItem) => item.status === "done" || item.status === "failed"

function IconAction({ label, onClick, children }: { readonly label: string; readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

function UploadRow({ item, onDismiss }: { readonly item: MediaUploadItem; readonly onDismiss: () => void }) {
  const { t } = useTranslation()
  const failed = item.status === "failed"

  return (
    <li className="flex min-h-14 items-center gap-2 py-2 pr-2 pl-4">
      <div className={cn("flex min-w-0 flex-1 flex-col gap-1", !isFinished(item) && "pr-2")}>
        <span className="truncate text-sm font-medium">{item.fileName}</span>
        <span className={cn("flex items-center gap-1.5 text-xs", failed ? "text-status-danger-foreground" : "text-muted-foreground")}>
          {isFinished(item) && (
            // The dot never carries the status alone: its text sits beside it.
            <span className={cn("size-[7px] shrink-0 rounded-full", failed ? "bg-status-danger" : "bg-status-live")} />
          )}
          {failed && item.failure !== null
            ? t(`mediaLibrary.upload.failure.${FAILURE_KEYS[item.failure]}`)
            : t(`mediaLibrary.upload.status.${item.status}`)}
        </span>
        {item.status === "uploading" && item.progress !== null && (
          <Progress value={item.progress * 100} className="my-1 bg-muted-strong" aria-label={item.fileName} />
        )}
      </div>
      {isFinished(item) && (
        <IconAction label={t("mediaLibrary.upload.dismiss")} onClick={onDismiss}>
          <X className="size-4" />
        </IconAction>
      )}
    </li>
  )
}

/** While the panel holds the window's corner, toasts stack above it instead of covering it. */
function useToastsAbove(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const panel = ref.current
    if (!enabled || !panel || typeof ResizeObserver === "undefined") return
    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      if (panel.offsetHeight === 0) root.style.removeProperty("--toaster-bottom")
      else root.style.setProperty("--toaster-bottom", `${panel.offsetHeight + 2 * PAGE_GAP_PX}px`)
    })
    observer.observe(panel)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--toaster-bottom")
    }
  }, [enabled])

  return ref
}

/** The uploads of this session, docked at the bottom right: it slides in with the first file and leaves when the list is cleared. */
export function MediaUploadPanel({ queue, placement }: MediaUploadPanelProps) {
  const { t } = useTranslation()
  const open = queue.items.length > 0
  const [expanded, setExpanded] = useState(true)
  // The rows as they were before the list emptied: the panel keeps them while it slides out.
  const [items, setItems] = useState(queue.items)
  if (open && items !== queue.items) setItems(queue.items)
  const ref = useToastsAbove(placement === "page")

  const inFlight = items.filter((item) => !isFinished(item)).length
  const failed = items.filter((item) => item.status === "failed").length
  const title =
    inFlight > 0
      ? t("mediaLibrary.upload.titleUploading", { count: inFlight })
      : failed > 0
        ? t("mediaLibrary.upload.titleFailed", { count: failed })
        : t("mediaLibrary.upload.titleDone", { count: items.length })

  const close = () => {
    queue.clearFinished()
    setExpanded(true)
  }

  const panel = (
    <CollapsiblePrimitive.Root
      ref={ref}
      open={open}
      className={cn("w-96", placement === "page" ? "fixed right-4 bottom-4 z-40 max-w-[calc(100vw-2rem)]" : "absolute right-2 bottom-2 z-20 max-w-[calc(100%-1rem)]")}
    >
      <CollapsiblePrimitive.Content
        className={cn(
          "overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-md",
          "data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-bottom-8 data-open:duration-(--duration-enter)",
          "data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-bottom-8 data-closed:duration-(--duration-exit)",
          "motion-reduce:animate-none",
        )}
      >
        <section aria-label={t("mediaLibrary.upload.panelTitle")}>
          <header className="flex items-center gap-1 py-2 pr-2 pl-4">
            <p aria-live="polite" className="min-w-0 flex-1 truncate text-sm font-medium">
              {title}
            </p>
            <IconAction
              label={t(expanded ? "mediaLibrary.upload.collapse" : "mediaLibrary.upload.expand")}
              onClick={() => setExpanded((current) => !current)}
            >
              <ChevronDown className={cn("size-4 transition-transform duration-(--duration-enter)", !expanded && "rotate-180")} />
            </IconAction>
            {inFlight === 0 && (
              <IconAction label={t("common.action.close")} onClick={close}>
                <X className="size-4" />
              </IconAction>
            )}
          </header>
          <Collapsible open={expanded}>
            <CollapsibleContent>
              <ul className="max-h-64 divide-y divide-border overflow-y-auto border-t border-border">
                {items.map((item) => (
                  <UploadRow key={item.id} item={item} onDismiss={() => queue.dismiss(item.id)} />
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        </section>
      </CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  )

  // In the body no ancestor's transform or overflow can move or clip it.
  return placement === "page" ? createPortal(panel, document.body) : panel
}
