// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { contentApi, type BulkUpdateBody } from "../api/content.api"
import { CONTENT_QUERY_KEYS } from "../consts/content.keys"
import { BACKREF_QUERY_KEY } from "@/features/shared"

export function useBulkUpdate(slug: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: BulkUpdateBody) => contentApi.bulkUpdate(slug, body),
    // Also after a failure: a request that timed out may still have written some of the entries.
    onSettled: (_data, _error, variables) => {
      void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.all })
      for (const id of variables.ids) {
        void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.detail(slug, id) })
      }
      void queryClient.invalidateQueries({ queryKey: [BACKREF_QUERY_KEY] })
    },
  })
}
