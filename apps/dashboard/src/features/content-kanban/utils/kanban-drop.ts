// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isKanbanAxisRequired, type Branch } from '@beechcms/core'
import type { KanbanCardDisplayModel } from '../types'
import { positionBetween } from './fractional'
import { colValueFromDroppableId, computeReorderBounds } from './kanban-reorder'

/** A cross-column drop on the null column of a required axis would empty a required field (the server answers 422). */
export function isBlockedKanbanDrop(axisBranch: Branch, destColValue: string | null, isSameColumn: boolean): boolean {
  return !isSameColumn && destColValue === null && isKanbanAxisRequired(axisBranch)
}

/** The column under the pointer: a card carries its column in its data, a column background in its id. */
export function columnOfDropTarget(over: {
  id: string | number
  data: { current?: Record<string, unknown> }
}): string | null {
  const colValue = over.data.current?.colValue
  return colValue !== undefined ? (colValue as string | null) : colValueFromDroppableId(String(over.id))
}

/**
 * The card (or column) a drop refers to. The ghost shares the dragged card's id and is not in the cache yet,
 * so a drop on it refers to the card it last settled next to.
 */
export function resolveDropTargetId(overId: string, entryId: string, settledOverId: string | null): string {
  return overId === entryId && settledOverId !== null ? settledOverId : overId
}

/** The positions around a card entering a column: before the card it is over, or at the end on the background. */
function computeInsertBounds(
  cards: KanbanCardDisplayModel[],
  overId: string,
): { before: string | null; after: string | null } {
  const overIdx = cards.findIndex(c => c.entryId === overId)
  if (overIdx < 0) return { before: cards[cards.length - 1]?.position ?? null, after: null }

  const before = cards[overIdx - 1]?.position ?? null
  const after = cards[overIdx].position
  // Guard: if cache still has a collision after deduplication, clamp after to null
  // rather than letting positionBetween crash with "a0 >= a0".
  return { before, after: before !== null && after !== null && before >= after ? null : after }
}

/** Where a dragged card lands: its new position, and the axis value it takes there. */
export function placeCard(drop: {
  entryId: string
  overId: string
  destColValue: string | null
  isSameColumn: boolean
  srcCards: KanbanCardDisplayModel[]
  destCards: KanbanCardDisplayModel[]
}): { position: string; axisValue: string | null } {
  const { entryId, overId, destColValue, isSameColumn, srcCards, destCards } = drop
  const { before, after } = isSameColumn
    ? computeReorderBounds(srcCards, entryId, overId)
    : computeInsertBounds(destCards, overId)
  return {
    position: positionBetween(before, after),
    axisValue: isSameColumn ? (srcCards.find(c => c.entryId === entryId)?.axisValue ?? null) : destColValue,
  }
}
