// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'
import type { FormLayout, Seed } from '@beechcms/core'
import { clearLayoutDraft, fingerprintLayout, saveLayoutDraft } from './layout-draft-storage'

/** How long after the last change the draft is written; changes in quick succession share one write. */
const DRAFT_SAVE_DELAY_MS = 400

interface LayoutDraftPersistenceArgs {
  readonly seed: Seed
  readonly draft: FormLayout
  /** The layout the draft is measured against. */
  readonly saved: FormLayout
  readonly isDirty: boolean
  readonly isDragging: boolean
}

/**
 * Keeps unsaved layout work in the tab's session storage so a reload resumes it (the entry editor shell reopens
 * the builder when a draft is waiting). It is written shortly after each change, but never mid-drag (the layout
 * does not change while a drag is in flight, so there is nothing new to keep), and straight away when the page
 * goes away, which a pending timer would not survive.
 */
export function useLayoutDraftPersistence({ seed, draft, saved, isDirty, isDragging }: LayoutDraftPersistenceArgs): void {
  const base = React.useMemo(() => fingerprintLayout(seed.layout as FormLayout | undefined), [seed.layout])
  const latestRef = React.useRef({ draft, saved, isDirty, isDragging })
  React.useEffect(() => {
    latestRef.current = { draft, saved, isDirty, isDragging }
  })

  const writeDraftNow = React.useCallback(() => {
    const latest = latestRef.current
    if (!latest.isDirty || latest.isDragging) return
    saveLayoutDraft(seed.slug, { base, saved: latest.saved, layout: latest.draft })
  }, [seed.slug, base])

  React.useEffect(() => {
    if (isDragging) return
    if (!isDirty) {
      clearLayoutDraft(seed.slug)
      return
    }
    const timer = window.setTimeout(writeDraftNow, DRAFT_SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [draft, isDirty, isDragging, seed.slug, writeDraftNow])

  React.useEffect(() => {
    window.addEventListener('pagehide', writeDraftNow)
    return () => window.removeEventListener('pagehide', writeDraftNow)
  }, [writeDraftNow])

  // Leaving the builder — cancel, closing the dialog, save — is not an interruption: it drops the draft.
  // A reload never runs this (the page is torn down without unmounting), which is the whole point.
  React.useEffect(() => () => clearLayoutDraft(seed.slug), [seed.slug])
}
