// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { queryOptions, useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { contentApi } from "../api/content.api"
import { FACET_QUERY_KEYS, CONTENT_QUERY_KEYS, TRASH_QUERY_KEYS } from "../consts/content.keys"
import { DASHBOARD_QUERY_KEYS } from "@/features/shared"
import { BACKREF_QUERY_KEY } from "@/features/shared"

/**
 * Hook for fetching schema facets (statuses, tags).
 * Stale time is set to 5 minutes as these don't change frequently.
 */
const contentFacetsQueryOptions = (slug: string) =>
  queryOptions({
    queryKey: FACET_QUERY_KEYS.bySlug(slug),
    queryFn: () => contentApi.fetchFacets(slug),
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 30 * 60 * 1000, // 30 minutes
  })

/** Starts (or reuses) the facets fetch ahead of the page that reads it. Rejects like the query does. */
export function prefetchContentFacets(queryClient: QueryClient, slug: string) {
  return queryClient.fetchQuery(contentFacetsQueryOptions(slug))
}

export function useContentFacets(slug: string | undefined) {
  return useQuery({ ...contentFacetsQueryOptions(slug ?? ""), enabled: Boolean(slug) })
}

/**
 * Hook for deleting content entries.
 * Automatically invalidates content lists on success.
 */
export function useDeleteContent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ slug, id, purge }: { slug: string; id: string; purge?: boolean }) =>
      contentApi.delete(slug, id, purge ? { purge: true } : undefined),
    onSuccess: () => {
      // Invalidate all content lists to trigger a refetch
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.all })
      // A soft delete creates a Trash row; a purge removes one. Either way the Trash is stale.
      void queryClient.invalidateQueries({ queryKey: TRASH_QUERY_KEYS.all })
      // Invalidate recent-activity so the dashboard feed reflects the deletion immediately
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.activity() })
      // Invalidate back-refs — deleted entry may have been a source
      void queryClient.invalidateQueries({ queryKey: [BACKREF_QUERY_KEY] })
    },
  })
}
