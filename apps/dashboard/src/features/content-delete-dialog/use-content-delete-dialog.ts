// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import type { Seed } from "@beechcms/core"

import {
  blockingReferences,
  BulkDeleteError,
  problemsOf,
  referenceLinks,
  relationInUseMessage,
  type ContentDeleteMode,
  type ReferenceLink,
} from "./relation-in-use"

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
  const [errorLinks, setErrorLinks] = React.useState<ReferenceLink[]>([])

  const handleConfirm = async () => {
    setIsDeleting(true)
    setError(null)
    setErrorLinks([])

    try {
      await onConfirm()
      onOpenChange(false)
    } catch (err) {
      const references = blockingReferences(problemsOf(err))
      const blocked = relationInUseMessage(t, references, resolvedMode)
      const message = err instanceof Error ? err.message : t("content.deleteDialog.failed")
      // A bulk failure also says how many entries stayed, which the reason alone does not.
      setError(blocked && err instanceof BulkDeleteError ? `${message} ${blocked}` : (blocked ?? message))
      setErrorLinks(referenceLinks(t, references, entryIds?.length === 1 ? entryIds[0] : undefined))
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
    errorLinks,
    handleConfirm,
    entryCount,
    previewIds,
    hasMore,
    resolvedMode,
  }
}
