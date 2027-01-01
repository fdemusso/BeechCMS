// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { InfiniteData } from '@tanstack/react-query'
import type { ContentListWithMeta } from '@/lib/content-api'

/** The cached pages of one kanban column. */
export type KanbanColumnPages = InfiniteData<ContentListWithMeta>

/** An entry as the board caches it: kanban lists carry the card's position too. */
type CachedEntry = ContentListWithMeta['items'][number] & { position?: string | null }

/** Gives each listed card its new position, leaving the order of the cached items as it is. */
export function withCardPositions(column: KanbanColumnPages, positions: ReadonlyMap<string, string>): KanbanColumnPages {
  return {
    ...column,
    pages: column.pages.map((page) => ({
      ...page,
      items: page.items.map((item) =>
        positions.has(item.id) ? { ...item, position: positions.get(item.id) } : item,
      ),
    })),
  }
}

/** Takes a card that left the column out of it. Every page carries the column's total, so all of them drop by one. */
export function withoutCard(column: KanbanColumnPages, entryId: string): KanbanColumnPages {
  return {
    ...column,
    pages: column.pages.map((page) => ({
      ...page,
      total: Math.max(0, page.total - 1),
      items: page.items.filter((item) => item.id !== entryId),
    })),
  }
}

/** Puts a card that entered the column first in its first page. Its position decides where the board shows it. */
export function withCardFirst(column: KanbanColumnPages, entry: CachedEntry): KanbanColumnPages {
  return {
    ...column,
    pages: column.pages.map((page, i) =>
      i === 0 ? { ...page, total: page.total + 1, items: [entry, ...page.items] } : page,
    ),
  }
}

/** The first cached copy of an entry among several cached versions of a column. */
export function findCachedEntry(
  columns: Array<KanbanColumnPages | undefined>,
  entryId: string,
): CachedEntry | undefined {
  for (const column of columns) {
    for (const page of column?.pages ?? []) {
      const found = page.items.find((item) => item.id === entryId)
      if (found) return found
    }
  }
  return undefined
}

/** An entry as it is after a move to another column. Without a cached copy only what the move set is known. */
export function movedEntry(
  cached: CachedEntry | undefined,
  move: { entryId: string; position: string; axisAlias: string; axisValue: string | null },
): CachedEntry {
  return {
    ...(cached ?? { id: move.entryId }),
    position: move.position,
    [move.axisAlias]: move.axisValue,
    data: { ...cached?.data, [move.axisAlias]: move.axisValue },
  } as CachedEntry
}
