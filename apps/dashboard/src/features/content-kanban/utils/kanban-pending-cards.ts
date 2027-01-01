// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { kanbanColumnEntryValue, type Branch } from '@beechcms/core'
import type { KanbanCardDisplayModel, KanbanCardSlots, ResolvedSlotField } from '../types'

/** Where a card was dropped, until the server confirms the move. */
export interface PendingMove {
  destColValue: string | null
  position: string
  axisValue: string | null
}

interface PendingCardsArgs {
  /** The cards the server has in this column. */
  readonly cards: readonly KanbanCardDisplayModel[]
  readonly pending: ReadonlyMap<string, PendingMove>
  readonly colValue: string | null
  readonly axisBranch: Branch
  /** The card of an entry arriving from another column, or null when that entry is not loaded. */
  readonly arrivingCard: (entryId: string, move: PendingMove) => KanbanCardDisplayModel | null
}

/** A card that shows the column's field must show the column it was dropped in. */
function withAxisValue(slots: KanbanCardSlots, axisBranch: Branch, axisValue: string | null): KanbanCardSlots {
  const value = kanbanColumnEntryValue(axisBranch, axisValue)
  const update = (slot: ResolvedSlotField): ResolvedSlotField => (slot.branch.id === axisBranch.id ? { ...slot, value } : slot)
  return {
    ...slots,
    header: slots.header && update(slots.header),
    subtitle: slots.subtitle && update(slots.subtitle),
    metadata: slots.metadata.map(update),
  }
}

/** By position; cards that have none come last, in the order they arrived. */
function byPosition(a: KanbanCardDisplayModel, b: KanbanCardDisplayModel): number {
  if (a.position === b.position) return 0
  if (a.position === null) return 1
  if (b.position === null) return -1
  return a.position < b.position ? -1 : 1
}

/** The cards of a column as the user left them: moves the server has not confirmed yet are already applied. */
export function applyPendingMoves({ cards, pending, colValue, axisBranch, arrivingCard }: PendingCardsArgs): KanbanCardDisplayModel[] {
  const staying = cards.filter((card) => {
    const move = pending.get(card.entryId)
    return !move || move.destColValue === colValue
  })
  const stayingIds = new Set(staying.map((card) => card.entryId))

  const moved = staying.map((card) => {
    const move = pending.get(card.entryId)
    if (!move) return card
    return {
      ...card,
      isPending: true,
      position: move.position,
      axisValue: move.axisValue,
      slots: card.slots && withAxisValue(card.slots, axisBranch, move.axisValue),
    }
  })

  const arriving = [...pending]
    .filter(([entryId, move]) => move.destColValue === colValue && !stayingIds.has(entryId))
    .map(([entryId, move]) => ({
      ...(arrivingCard(entryId, move) ?? { entryId, title: entryId }),
      axisValue: move.axisValue,
      position: move.position,
      isPending: true,
    }))

  return [...moved, ...arriving].sort(byPosition)
}
