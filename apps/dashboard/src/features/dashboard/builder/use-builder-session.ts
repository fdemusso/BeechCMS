// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import {
  checkDashboardWidgets,
  validateDashboardLayout,
  GLOBAL_SCOPE,
  hasPermission,
  type DashboardLayout,
  type EffectivePermissions,
} from '@beechcms/core'
import { toast } from 'sonner'
import { DASHBOARD_QUERY_KEYS, useSchema } from '@/features/shared'
import { isApiError, problemCode } from '@/lib/http/api-error'
import { knownWidgetTypes } from '../registry/widget-registry'
import { dashboardBuilderApi } from './api/dashboard-layout.api'
import { DASHBOARD_DRAFT_KEY, clearDashboardDraft, loadDashboardDraft } from './dashboard-draft-storage'
import { invalidWidgetsText } from './invalid-widgets-text'
import { useDashboardBuilder } from './use-dashboard-builder'
import { useLayoutRoles } from './use-layout-roles'

interface UseBuilderSessionArgs {
  /** The layout the server holds (null: nothing stored), to tell whether a kept draft still applies. */
  readonly serverLayout: DashboardLayout | null
  readonly initialLayout: DashboardLayout
  readonly updatedAt: number | null
  readonly permissions: EffectivePermissions
  readonly onClose: () => void
  readonly onMutated: () => void
  /** The stored layout changed since it was loaded. */
  readonly onConflict: () => void
}

/** One editing session of the dashboard layout: the draft, how it is checked and saved, and the reset to the default. */
export function useBuilderSession({
  serverLayout,
  initialLayout,
  updatedAt,
  permissions,
  onClose,
  onMutated,
  onConflict,
}: UseBuilderSessionArgs) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { data: seeds = [] } = useSchema()

  const { data: roles } = useLayoutRoles(hasPermission(permissions, 'manage_roles', GLOBAL_SCOPE))

  // Unsaved work from before a reload, if the server layout has not moved on since.
  const recovered = React.useMemo(() => {
    const lookup = loadDashboardDraft(DASHBOARD_DRAFT_KEY, serverLayout)
    return lookup.status === 'ready' ? lookup.draft : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const ops = useDashboardBuilder({
    initialLayout: recovered?.saved ?? initialLayout,
    restoredDraft: recovered?.layout,
  })
  const [isSaving, setIsSaving] = React.useState(false)

  async function save() {
    const seedSlugs = new Set(seeds.map((s) => s.slug))
    // Without a loaded list the server decides (422 on an unknown role id).
    const roleIds = roles ? new Set(roles.map((r) => r.id)) : undefined
    const result = validateDashboardLayout(ops.draft, {
      seedSlugs,
      knownWidgetTypes: knownWidgetTypes(),
      ...(roleIds ? { roleIds } : {}),
    })
    if (!result.ok) {
      toast.error(result.errors[0] ?? t('dashboard.builder.save.error'))
      return
    }
    const { issues } = checkDashboardWidgets(result.cleaned, seeds)
    if (issues.length > 0) {
      toast.error(invalidWidgetsText(result.cleaned, issues, t))
      return
    }

    setIsSaving(true)
    try {
      await dashboardBuilderApi.saveLayout(result.cleaned, updatedAt)
      clearDashboardDraft(DASHBOARD_DRAFT_KEY)
      toast.success(t('dashboard.builder.saved'))
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.layout() })
      onMutated()
      onClose()
    } catch (err) {
      if (problemCode(err) === 'layout-conflict') {
        onConflict()
        return
      }
      const body = isApiError(err) ? err.data : null
      toast.error(body?.detail ?? body?.title ?? t('dashboard.builder.save.error'))
    } finally {
      setIsSaving(false)
    }
  }

  async function reset() {
    try {
      await dashboardBuilderApi.resetLayout(updatedAt)
      clearDashboardDraft(DASHBOARD_DRAFT_KEY)
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.layout() })
      onMutated()
      toast.success(t('dashboard.builder.resetDone'))
      onClose()
    } catch (err) {
      if (problemCode(err) === 'layout-conflict') {
        onConflict()
        return
      }
      toast.error(t('dashboard.builder.save.error'))
    }
  }

  return { ops, isSaving, save, reset }
}
