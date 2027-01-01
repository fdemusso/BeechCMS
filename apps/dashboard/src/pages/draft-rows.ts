// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { SortingState } from "@tanstack/react-table"
import type { ToolbarFiltersState } from "@/features/content-toolbar"
import type { DraftSummary } from "@/features/drafts"
import { matchesFilterGroupStrict } from "@/lib/filter-dsl"
import { compareText } from "@/lib/locale"

/** The value a column of the drafts table filters by; the day, not the instant, for `updatedAt`. */
function draftFieldValue(draft: DraftSummary, columnId: string): string | undefined {
  switch (columnId) {
    case "seedLabel": return draft.seedLabel
    case "title": return draft.title
    case "updatedAt": return new Date(draft.updatedAt * 1000).toISOString().slice(0, 10)
    case "lastModifiedBy": return draft.lastModifiedBy.name ?? draft.lastModifiedBy.email
    default: return undefined
  }
}

function matchesSearch(draft: DraftSummary, search: string): boolean {
  const { name, email } = draft.lastModifiedBy
  return [draft.title, draft.seedLabel, name ?? "", email].some((text) => text.toLowerCase().includes(search))
}

function compareDrafts(a: DraftSummary, b: DraftSummary, columnId: string): number {
  if (columnId === "updatedAt") return a.updatedAt - b.updatedAt
  return compareText(draftFieldValue(a, columnId) ?? "", draftFieldValue(b, columnId) ?? "")
}

interface DraftRowsQuery {
  readonly search: string
  readonly filters: ToolbarFiltersState
  readonly sorting: SortingState
}

/** The rows of the drafts table: searched, then filtered by every column, then sorted in the chosen language. */
export function selectDraftRows(drafts: readonly DraftSummary[], { search, filters, sorting }: DraftRowsQuery): DraftSummary[] {
  const needle = search.trim().toLowerCase()
  const groups = Object.entries(filters).filter(([, group]) => group.conditions.length > 0)
  const rows = drafts.filter(
    (draft) =>
      (!needle || matchesSearch(draft, needle)) &&
      groups.every(([columnId, group]) => matchesFilterGroupStrict(draftFieldValue(draft, columnId), group)),
  )
  if (sorting.length === 0) return rows

  const { id, desc } = sorting[0]
  return rows.sort((a, b) => (desc ? compareDrafts(b, a, id) : compareDrafts(a, b, id)))
}
