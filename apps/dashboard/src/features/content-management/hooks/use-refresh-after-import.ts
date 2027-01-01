// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useCallback } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { CONTENT_QUERY_KEYS, FACET_QUERY_KEYS } from "../consts/content.keys"

/**
 * Refreshes the lists and the filters of a content type once an import has added entries to it. It lives here
 * rather than in the import wizard because these keys belong to this slice and content-transfer must not import it.
 */
export function useRefreshAfterImport(slug: string | undefined): () => void {
  const queryClient = useQueryClient()
  return useCallback(() => {
    if (!slug) return
    void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.lists() })
    void queryClient.invalidateQueries({ queryKey: FACET_QUERY_KEYS.bySlug(slug) })
  }, [queryClient, slug])
}
