// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { generateDefaultLayout, reconcileLayoutWithSeed, type FormLayout, type Seed } from '@beechcms/core'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { isApiError } from '@/lib/http/api-error'
import { resetLayout, saveLayout } from '../api/layout.api'
import { loadLayoutDraft } from './layout-draft-storage'
import { useLayoutBuilder } from './use-layout-builder'

/** One editing session of a form layout: where it starts from, its changes, and how it is saved or reset. */
export function useLayoutSession(seed: Seed, onSaved: () => void) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [isSaving, setIsSaving] = React.useState(false)

  // Unsaved work from a previous visit (or before a reload), if the server layout has not moved on since.
  const draftLookup = React.useMemo(
    () => loadLayoutDraft(seed),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seed.slug]
  )
  const restored = draftLookup.status === 'ready' ? draftLookup.draft : null

  const initialLayout = React.useMemo(
    () => {
      // A restored draft keeps the saved layout it was measured against, so "unsaved" stays accurate.
      if (restored) return reconcileLayoutWithSeed(restored.saved, seed)
      const stored = seed.layout as FormLayout | undefined
      if (stored) {
        return reconcileLayoutWithSeed(stored, seed)
      }
      return generateDefaultLayout(seed)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seed.slug]
  )
  const restoredLayout = React.useMemo(
    () => (restored ? reconcileLayoutWithSeed(restored.layout, seed) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seed.slug]
  )

  const ops = useLayoutBuilder({ seed, initialLayout, restoredDraft: restoredLayout })

  async function save() {
    setIsSaving(true)
    try {
      await saveLayout(seed.slug, ops.draft)
      toast.success(t('layoutBuilder.saved'))
      void queryClient.invalidateQueries({ queryKey: ['schema'] })
      onSaved()
    } catch (err) {
      const body = isApiError(err) ? err.data : null
      toast.error(body?.detail ?? body?.title ?? t('layoutBuilder.save.error'))
    } finally {
      setIsSaving(false)
    }
  }

  async function reset() {
    try {
      await resetLayout(seed.slug)
      ops.reset()
      void queryClient.invalidateQueries({ queryKey: ['schema'] })
      toast.success(t('layoutBuilder.resetDone'))
    } catch {
      toast.error(t('layoutBuilder.save.error'))
    }
  }

  return { ops, isSaving, save, reset }
}
