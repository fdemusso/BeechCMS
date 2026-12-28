// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import type { Seed } from "@beechcms/core"

import { isApiError } from "@/lib/http/api-error"
import { relationInUseMessage } from "./relation-in-use"

/** `trash` = reversible move to the Trash; `purge` = irreversible erasure (GDPR path). */
type ContentDeleteMode = "trash" | "purge"

export interface ContentDeleteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  seed: Seed
  entryIds: string[] | null
  onConfirm: () => Promise<void>
  /** Defaults to `trash`; `purge` is the Trash's Delete-forever path. */
  mode?: ContentDeleteMode
}

export function useContentDeleteDialog({
  entryIds,
  onConfirm,
  onOpenChange,
  mode,
}: Pick<ContentDeleteDialogProps, "entryIds" | "onConfirm" | "onOpenChange" | "mode">) {
  const { t } = useTranslation()
  const resolvedMode: ContentDeleteMode = mode ?? "trash"
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const handleConfirm = async () => {
    setIsDeleting(true)
    setError(null)

    try {
      await onConfirm()
      onOpenChange(false)
    } catch (err) {
      const blocked = resolvedMode === "purge" && isApiError(err) ? relationInUseMessage(t, [err.data]) : null
      setError(blocked ?? (err instanceof Error ? err.message : "Error during deletion"))
    } finally {
      setIsDeleting(false)
    }
  }

  const entryCount = entryIds?.length ?? 0
  const previewIds = entryIds?.slice(0, 3) ?? []
  const hasMore = entryCount > previewIds.length

  return {
    isDeleting,
    error,
    handleConfirm,
    entryCount,
    previewIds,
    hasMore,
    resolvedMode,
  }
}
