// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { contentApi } from "../api/content.api"
import { CONTENT_QUERY_KEYS, FACET_QUERY_KEYS } from "../consts/content.keys"
import { DASHBOARD_QUERY_KEYS, GLOBAL_DRAFTS_QUERY_KEY } from "@/features/shared"
import { BACKREF_QUERY_KEY } from "@/features/shared"
import type { ContentEntry } from "@/lib/dynamic-columns"

/**
 * True for the relation-label stub `useContentList` primes into the detail cache: `updated_at: null` and `data` holding
 * only the target's display name. A row read from `GET /api/content/:slug/:id` always carries `updated_at`.
 */
function isRelationLabelStub(entry: ContentEntry | undefined): boolean {
  return entry !== undefined && entry.updated_at === null
}

/**
 * Hook for fetching a single content entry. A primed relation-label stub is never returned as the entry: it is
 * stale at once (so mounting the editor refetches it), and reports it as loading until the full row lands.
 */
export function useContentEntry(slug: string | undefined, id: string | undefined) {
  const query = useQuery({
    queryKey: CONTENT_QUERY_KEYS.detail(slug || "", id || ""),
    queryFn: () => {
      if (!slug || !id) throw new Error("Slug and ID are required")
      return contentApi.fetchById(slug, id)
    },
    enabled: Boolean(slug && id),
    staleTime: (cached) => (isRelationLabelStub(cached.state.data) ? 0 : 10 * 1000), // 10 seconds for real rows
  })
  // The editor seeds its form from `data`: seeding it from `{ title: label }` would show an almost empty entry.
  if (isRelationLabelStub(query.data)) {
    return Object.assign(Object.create(query), { data: undefined, isLoading: true })
  }
  return query
}

export function useDraftEntry(slug: string | undefined, id: string | undefined) {
  return useQuery({
    queryKey: CONTENT_QUERY_KEYS.draft(slug || "", id || ""),
    queryFn: () => {
      if (!slug || !id) throw new Error("Slug and ID are required")
      return contentApi.fetchDraft(slug, id)
    },
    enabled: Boolean(slug && id),
    staleTime: 10 * 1000,
    retry: false,
  })
}

export function useSaveDraft() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ slug, id, data, version }: { slug: string; id: string; data: Record<string, unknown>; version: number | null }) =>
      contentApi.saveDraft(slug, id, data, version),
    onSuccess: (_, { slug, id }) => {
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.draft(slug, id) })
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.detail(slug, id) })
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.all })
      void queryClient.invalidateQueries({ queryKey: GLOBAL_DRAFTS_QUERY_KEY })
    },
  })
}

export function usePublishDraft() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ slug, id }: { slug: string; id: string }) =>
      contentApi.publishDraft(slug, id),
    onSuccess: (_, { slug, id }) => {
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.all })
      void queryClient.invalidateQueries({ queryKey: FACET_QUERY_KEYS.all })
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.draft(slug, id) })
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.activity() })
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.stats() })
      void queryClient.invalidateQueries({ queryKey: GLOBAL_DRAFTS_QUERY_KEY })
    },
  })
}

export function useDiscardDraft() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ slug, id }: { slug: string; id: string }) =>
      contentApi.discardDraft(slug, id),
    onSuccess: (_, { slug, id }) => {
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.draft(slug, id) })
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.detail(slug, id) })
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.all })
      void queryClient.invalidateQueries({ queryKey: GLOBAL_DRAFTS_QUERY_KEY })
    },
  })
}

/**
 * Hook for creating or updating content entries.
 * Automatically invalidates content lists on success.
 */
export function useSaveContent() {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({
      slug,
      id,
      data,
      ifMatch,
    }: {
      slug: string;
      id?: string;
      data: Record<string, unknown>;
      ifMatch?: string;
    }) => {
      if (id) {
        return contentApi.update(slug, id, data, ifMatch)
      }
      return contentApi.create(slug, data)
    },
    onSuccess: (_, variables) => {
      // Invalidate all content lists for this slug
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.all })
      
      // Invalidate facets (statuses, tags) which might have changed
      void queryClient.invalidateQueries({ queryKey: FACET_QUERY_KEYS.all })
      
      // Invalidate the specific detail query if it was an update
      if (variables.id) {
        void queryClient.invalidateQueries({ 
          queryKey: CONTENT_QUERY_KEYS.detail(variables.slug, variables.id) 
        })
      }
      
      // Invalidate recent-activity so the dashboard feed reflects the change immediately
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.activity() })

      // Invalidate stats as status change might affect counts
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.stats() })

      // Invalidate back-refs — saved entry may point to new/different targets
      void queryClient.invalidateQueries({ queryKey: [BACKREF_QUERY_KEY] })

      // Invalidate global drafts list
      void queryClient.invalidateQueries({ queryKey: GLOBAL_DRAFTS_QUERY_KEY })
    },
  })
}
