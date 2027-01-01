// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { kanbanColumnEntryValue, type Branch, type KanbanCardConfig, type Seed } from '@beechcms/core'
import type { ElementFormatter } from '@/lib/conditional-format'
import type { ContentListWithMeta } from '@/lib/content-api'
import type { ContentEntry } from '@/lib/dynamic-columns'
import type { KanbanCardDisplayModel } from '../types'
import { buildKanbanCardDisplayModel } from '../utils/kanban-card-display'
import { applyPendingMoves, type PendingMove } from '../utils/kanban-pending-cards'

/** An entry from any loaded column of the board. */
function findLoadedEntry(queryClient: QueryClient, boardKey: readonly unknown[], entryId: string): ContentEntry | undefined {
  for (const [, data] of queryClient.getQueriesData<InfiniteData<ContentListWithMeta>>({ queryKey: boardKey })) {
    for (const page of data?.pages ?? []) {
      const entry = page.items.find((item) => item.id === entryId)
      if (entry) return entry
    }
  }
  return undefined
}

interface KanbanColumnCardsArgs {
  readonly seedSlug: string
  readonly axisBranchId: string | null | undefined
  readonly axisBranch: Branch
  readonly colValue: string | null
  /** The cards the server has in this column. */
  readonly cards: readonly KanbanCardDisplayModel[]
  readonly pendingCards: ReadonlyMap<string, PendingMove>
  readonly seed: Seed
  readonly cardConfig?: KanbanCardConfig
  readonly formatElement: ElementFormatter
}

/** The cards a column shows, with the moves still being saved already applied. */
export function useKanbanColumnCards({
  seedSlug, axisBranchId, axisBranch, colValue, cards, pendingCards, seed, cardConfig, formatElement,
}: KanbanColumnCardsArgs): KanbanCardDisplayModel[] {
  const queryClient = useQueryClient()

  return React.useMemo(() => applyPendingMoves({
    cards,
    pending: pendingCards,
    colValue,
    axisBranch,
    arrivingCard: (entryId, move) => {
      const entry = findLoadedEntry(queryClient, ['kanban', seedSlug, axisBranchId], entryId)
      if (!entry) return null
      const movedEntry = {
        ...entry,
        data: { ...entry.data, [axisBranch.alias]: kanbanColumnEntryValue(axisBranch, move.axisValue) },
      }
      return buildKanbanCardDisplayModel(movedEntry, axisBranch, move.axisValue, seed, cardConfig, formatElement(movedEntry))
    },
  }), [cards, pendingCards, colValue, axisBranch, queryClient, seedSlug, axisBranchId, seed, cardConfig, formatElement])
}
