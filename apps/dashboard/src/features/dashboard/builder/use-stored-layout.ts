// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { generateDefaultDashboardLayout, type DashboardLayout } from '@beechcms/core'
import { DASHBOARD_QUERY_KEYS, useSchema } from '@/features/shared'
import { usePermissions } from '@/features/shared/hooks/use-permissions'
import { dashboardBuilderApi } from './api/dashboard-layout.api'
import { DASHBOARD_DRAFT_KEY, clearAllDashboardDrafts, loadDashboardDraft } from './dashboard-draft-storage'

interface UseStoredLayoutArgs {
  readonly open: boolean
  /** Opened because a draft was found after a reload: if it turns out to be stale the dialog closes again. */
  readonly recovering: boolean
  /** What the builder starts from when the server has no layout and none can be generated. */
  readonly initialLayout: DashboardLayout
  readonly onOpenChange: (open: boolean) => void
}

/** The layout the builder dialog edits: loaded fresh at every opening, and again after a save conflict. */
export function useStoredLayout({ open, recovering, initialLayout, onOpenChange }: UseStoredLayoutArgs) {
  const queryClient = useQueryClient()
  const { data: seeds = [] } = useSchema()
  const { effective, isLoading: permissionsLoading } = usePermissions()
  const [conflictOpen, setConflictOpen] = React.useState(false)
  // Each opening checks once whether a reload left a draft behind (reset while closed).
  const recoveryChecked = React.useRef(false)

  const generatedDefault = React.useMemo(() => generateDefaultDashboardLayout(seeds, effective), [seeds, effective])

  // Always fetch the current version: it is echoed as `If-Match`. Focus/reconnect refetches would drop the draft.
  const { data, isFetching, refetch } = useQuery({
    queryKey: ['dashboard-builder-layout'],
    queryFn: dashboardBuilderApi.getLayout,
    enabled: open,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  // Only while open: Save refetches the layout as the dialog closes, and a skeleton swapped in then would replace
  // the builder in the middle of its exit fade.
  const isLoading = open && (isFetching || permissionsLoading)

  // Reopened after a reload for a draft: if that draft no longer applies (the server moved on, or it was
  // already gone) there is nothing to resume, so the dialog steps aside instead of showing an unasked builder.
  React.useEffect(() => {
    if (!open) {
      recoveryChecked.current = false
      return
    }
    if (!recovering || recoveryChecked.current || isLoading) return
    recoveryChecked.current = true
    if (loadDashboardDraft(DASHBOARD_DRAFT_KEY, data?.layout ?? null).status !== 'ready') {
      clearAllDashboardDrafts()
      onOpenChange(false)
    }
  }, [open, recovering, isLoading, data, onOpenChange])

  return {
    permissions: effective,
    /** What the server holds, or null when nothing is stored. */
    serverLayout: data?.layout ?? null,
    draftSource: data?.layout ?? generatedDefault ?? initialLayout,
    updatedAt: data?.updatedAt ?? null,
    isLoading,
    refetch: () => { void refetch() },
    conflictOpen,
    setConflictOpen,
    reloadAfterConflict: () => {
      setConflictOpen(false)
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.layout() })
      void refetch()
    },
    // Leaving the builder (Back, Esc, Save, a click outside) is not an interruption: it drops the draft.
    // A reload never runs this, which is the whole point.
    handleOpenChange: (next: boolean) => {
      if (!next) clearAllDashboardDrafts()
      onOpenChange(next)
    },
  }
}
