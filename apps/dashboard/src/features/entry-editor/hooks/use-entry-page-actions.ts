// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
// Module path, not the barrel: suites mock the barrel with a fixed object.
import { useDeclarePageActions } from "@/features/shared/hooks/use-page-actions"
import { buildEntryPageActions, type EntryPageActionHandlers, type EntryPageActionsInput } from "../lib/entry-page-actions"

interface UseEntryPageActionsInput extends Omit<EntryPageActionsInput, "handlers"> {
  /** False: the command palette gets nothing from this editor. */
  readonly isPublished: boolean
  /** The editor's own handlers; they may be new on every render. */
  readonly handlers: {
    readonly save: () => Promise<void>
    readonly publishDraft: () => Promise<void>
    readonly requestDiscardDraft: () => void
    readonly remove: () => Promise<void>
  }
}

/** Publishes the editor's actions to the command palette while it is open. */
export function useEntryPageActions({
  isPublished, handlers, t, schemaSlug, entryId, title, ready, isCreate, isDraftContext, effectiveDraftContext,
  hasSaveDropdown, hasPendingDraftNotice, hasRestrictedRefs, isReadOnly, isWorking,
}: UseEntryPageActionsInput): void {
  // Handlers are re-created every render; the ref keeps the declaration from re-publishing per keystroke.
  const handlersRef = React.useRef(handlers)
  React.useEffect(() => {
    handlersRef.current = handlers
  })
  const stableHandlers = React.useMemo<EntryPageActionHandlers>(
    () => ({
      save: () => void handlersRef.current.save(),
      publishDraft: () => void handlersRef.current.publishDraft(),
      requestDiscardDraft: () => handlersRef.current.requestDiscardDraft(),
      remove: () => void handlersRef.current.remove(),
    }),
    [],
  )
  const declaration = React.useMemo(
    () =>
      buildEntryPageActions({
        t, schemaSlug, entryId, title, ready, isCreate, isDraftContext, effectiveDraftContext,
        hasSaveDropdown, hasPendingDraftNotice, hasRestrictedRefs, isReadOnly, isWorking, handlers: stableHandlers,
      }),
    [
      t, schemaSlug, entryId, title, ready, isCreate, isDraftContext, effectiveDraftContext,
      hasSaveDropdown, hasPendingDraftNotice, hasRestrictedRefs, isReadOnly, isWorking, stableHandlers,
    ],
  )
  useDeclarePageActions(isPublished ? declaration : null)
}
