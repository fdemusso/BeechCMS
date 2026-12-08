// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useLocation, useMatch, useNavigate } from "react-router-dom"

/** Keep in sync with App.tsx (asserted by app.test.tsx). */
export const ENTRY_TEMPLATE_EDITOR_PATH = "/content/:slug/entry-templates/:templateId"
export const NEW_ENTRY_TEMPLATE_ID = "new"

export interface EntryTemplateEditorTarget {
  /** `undefined`: a new template. */
  readonly templateId: string | undefined
}

export interface EntryTemplateEditorRoute {
  /** The template route of this seed is the current location. */
  readonly open: boolean
  /** What the dialog edits. It outlives `open` by the exit fade, so the dialog can fade out. */
  readonly target: EntryTemplateEditorTarget | null
  readonly openNew: () => void
  readonly openEdit: (templateId: string) => void
  readonly close: () => void
}

/** Drives the template authoring dialog from the URL, so closing a dirty form hits the same blocker as an entry. */
export function useEntryTemplateEditorRoute(slug: string): EntryTemplateEditorRoute {
  const navigate = useNavigate()
  const location = useLocation()
  const match = useMatch(ENTRY_TEMPLATE_EDITOR_PATH)
  const routeTemplateId = match?.params.slug === slug ? match.params.templateId : undefined
  const open = routeTemplateId !== undefined
  const templateId = routeTemplateId === NEW_ENTRY_TEMPLATE_ID ? undefined : routeTemplateId

  const [target, setTarget] = React.useState<EntryTemplateEditorTarget | null>(null)

  React.useEffect(() => {
    if (open) setTarget({ templateId })
  }, [open, templateId])

  React.useEffect(() => {
    if (!open && target) {
      // Outlasts the dialog's 200ms exit fade; unmounting sooner cuts it off mid-fade.
      const id = window.setTimeout(() => setTarget(null), 250)
      return () => window.clearTimeout(id)
    }
  }, [open, target])

  const openTemplate = React.useCallback(
    (id: string) => navigate(`/content/${slug}/entry-templates/${id}${location.search}`),
    [navigate, slug, location.search]
  )
  const openNew = React.useCallback(() => openTemplate(NEW_ENTRY_TEMPLATE_ID), [openTemplate])
  const close = React.useCallback(() => navigate(`/content/${slug}${location.search}`), [navigate, slug, location.search])

  return { open, target, openNew, openEdit: openTemplate, close }
}
