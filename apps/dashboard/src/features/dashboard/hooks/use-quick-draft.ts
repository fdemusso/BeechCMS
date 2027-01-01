// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"
import { DASHBOARD_QUERY_KEYS, GLOBAL_DRAFTS_QUERY_KEY } from "@/features/shared"
import { rpc } from "@/lib/rpc"
import { WIDGET_ENTRIES_KEYS } from "./use-widget-entries"

export interface QuickDraftSeedOption {
  slug: string
  label: string
  /** Alias del branch che funge da nome leggibile dell'entry (es. "title", "name", "author") */
  displayNameAlias: string
  /** Etichetta da mostrare nel campo di input (es. "Titolo", "Nome", "Autore") */
  displayNameLabel: string
}

/** How long the confirmation stays before the editor of the new draft opens. */
const OPEN_DRAFT_DELAY_MS = 800

/** Creates a draft from a name and a content type, then opens it. */
export function useQuickDraft(seeds: readonly QuickDraftSeedOption[], onCreated?: (id: string, seedSlug: string) => void) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [title, setTitle] = useState("")
  const [selectedSlug, setSelectedSlug] = useState(seeds[0]?.slug ?? "")
  const [isCreated, setIsCreated] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The list can arrive, or lose the chosen type, after the first render.
  const seed = seeds.find((option) => option.slug === selectedSlug) ?? seeds[0]
  const seedSlug = seed?.slug ?? ""
  const nameAlias = seed?.displayNameAlias ?? "title"

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      const response = await rpc.api.content[":slug"].$post({
        param: { slug: seedSlug },
        json: { status: "draft", [nameAlias]: title },
      })
      const { id } = await response.json()
      return { id, seedSlug }
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["content"] })
      void queryClient.invalidateQueries({ queryKey: WIDGET_ENTRIES_KEYS.recentContent(created.seedSlug) })
      void queryClient.invalidateQueries({ queryKey: WIDGET_ENTRIES_KEYS.pendingDrafts(created.seedSlug) })
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.activity() })
      void queryClient.invalidateQueries({ queryKey: GLOBAL_DRAFTS_QUERY_KEY })
      onCreated?.(created.id, created.seedSlug)
      setIsCreated(true)
      setTimeout(() => {
        void navigate(`/content/${created.seedSlug}/${created.id}`)
      }, OPEN_DRAFT_DELAY_MS)
    },
    onError: (failure: Error) => {
      setError(failure.message || t("dashboard.widgets.quickDraft.errorCreating"))
    },
  })

  const isComplete = title.trim() !== "" && seedSlug !== ""

  return {
    title,
    setTitle,
    seed,
    selectSeed: setSelectedSlug,
    nameAlias,
    isCreated,
    isPending,
    canSubmit: isComplete && !isPending,
    error,
    submit: () => {
      setError(null)
      if (isComplete) mutate()
    },
  }
}
