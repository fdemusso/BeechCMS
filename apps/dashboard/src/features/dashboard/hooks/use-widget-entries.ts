// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useCallback } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { DASHBOARD_QUERY_KEYS } from "@/features/shared"
import type { ContentEntry } from "@/lib/dynamic-columns"
import { rpc } from "@/lib/rpc"

const ENTRIES_STALE_TIME_MS = 3 * 60 * 1000

/** The cache keys of the widgets that list entries of a seed. */
export const WIDGET_ENTRIES_KEYS = {
  recentContent: (seedSlug: string) => ["widget", "recent-content", seedSlug] as const,
  pendingDrafts: (seedSlug: string) => ["widget", "pending-drafts", seedSlug] as const,
}

type EntriesQuery = NonNullable<Parameters<(typeof rpc.api.content)[":slug"]["$get"]>[0]>["query"]

async function fetchEntries(seedSlug: string, query: EntriesQuery): Promise<ContentEntry[]> {
  const response = await rpc.api.content[":slug"].$get({ param: { slug: seedSlug }, query })
  const body = await response.json()
  return Array.isArray(body) ? body : body.items
}

/** The five entries of a seed that changed last. */
export function useRecentContent(seedSlug: string) {
  return useQuery({
    queryKey: WIDGET_ENTRIES_KEYS.recentContent(seedSlug),
    queryFn: () => fetchEntries(seedSlug, { limit: "5", sortBy: "updated_at", sortDir: "desc" }),
    enabled: !!seedSlug,
    staleTime: ENTRIES_STALE_TIME_MS,
  })
}

/** The first ten entries of a seed with a draft waiting to be published. */
export function usePendingDrafts(seedSlug: string) {
  return useQuery({
    queryKey: WIDGET_ENTRIES_KEYS.pendingDrafts(seedSlug),
    queryFn: () => fetchEntries(seedSlug, { has_pending_draft: "1", limit: "10" }),
    enabled: !!seedSlug,
    staleTime: ENTRIES_STALE_TIME_MS,
  })
}

/** Publishes the draft of an entry and refreshes the widgets that show it. */
export function usePublishPendingDraft(seedSlug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      await rpc.api.content[":slug"][":id"].draft.publish.$post({ param: { slug: seedSlug, id } })
      return id
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: WIDGET_ENTRIES_KEYS.pendingDrafts(seedSlug) })
      void queryClient.invalidateQueries({ queryKey: WIDGET_ENTRIES_KEYS.recentContent(seedSlug) })
      // Invalidate recent-activity so the dashboard feed reflects the publication immediately
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.activity() })
    },
  })
}

/** Refreshes every widget on the page, for when an entry was saved from one of them. */
export function useRefreshWidgets(): () => void {
  const queryClient = useQueryClient()
  return useCallback(() => { void queryClient.invalidateQueries({ queryKey: ["widget"] }) }, [queryClient])
}
