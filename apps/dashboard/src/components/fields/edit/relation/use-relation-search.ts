// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useQuery } from "@tanstack/react-query"
import { useDebounce } from "@/hooks/use-debounce"
import { useFieldsConfig } from "../../context"
import type { useRelationLabel } from "../../relation-label"

const SEARCH_DEBOUNCE_MS = 250
const SEARCH_STALE_TIME_MS = 10 * 1000

/** Results a relation picker asks for at a time. */
export const RELATION_PAGE_SIZE = 20

export type RelationEntry = Awaited<ReturnType<ReturnType<typeof useFieldsConfig>["searchRelations"]>>[number]

interface RelationSearchArgs {
  readonly targetSlug: string | undefined
  /** Nothing is fetched while the picker is closed. */
  readonly open: boolean
  readonly search: string
  readonly limit?: number
}

/** The entries a relation picker offers, searched on the server as the user types. */
export function useRelationSearch({ targetSlug, open, search, limit = RELATION_PAGE_SIZE }: RelationSearchArgs) {
  const { searchRelations, queryKeys } = useFieldsConfig()
  const debouncedSearch = useDebounce(search, SEARCH_DEBOUNCE_MS)

  const { data, isFetching } = useQuery({
    queryKey: [...queryKeys.lists(), targetSlug, "relation-search", debouncedSearch, limit],
    queryFn: () => searchRelations(targetSlug!, { search: debouncedSearch || undefined, limit }),
    enabled: Boolean(targetSlug && open),
    staleTime: SEARCH_STALE_TIME_MS,
    placeholderData: (previous) => previous,
  })

  return { entries: data ?? [], isFetching }
}

/** The name of an entry in a relation picker: its display field, else its slug, else its id. */
export function relationEntryLabel(
  entry: RelationEntry,
  labelOf: ReturnType<typeof useRelationLabel>,
  labelAlias: string,
): string {
  const label = labelOf(entry.data, labelAlias)
  if (label != null && label !== "") return String(label)
  return typeof entry.slug === "string" ? entry.slug : entry.id
}
