// @vitest-environment node
// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import type { KanbanCardDisplayModel } from '../types'
import { columnOfDropTarget, placeCard, resolveDropTargetId } from './kanban-drop'

function makeCard(entryId: string, position: string | null, axisValue: string | null = 'done'): KanbanCardDisplayModel {
  return { entryId, title: entryId, axisValue, position }
}

describe('columnOfDropTarget', () => {
  it.each([
    ['the column a card carries', { id: 'e1', data: { current: { colValue: 'done' } } }, 'done'],
    ['the null column a card carries', { id: 'col:done', data: { current: { colValue: null } } }, null],
    ['the column in the id of a column background', { id: 'col:done', data: {} }, 'done'],
  ])('reads %s', (_name, over, expected) => {
    const column = columnOfDropTarget(over)

    expect(column).toBe(expected)
  })
})

describe('resolveDropTargetId', () => {
  it.each([
    ['the card the ghost settled next to, for a drop on the ghost', 'dragged', 'neighbour', 'neighbour'],
    ['the ghost itself when it never settled', 'dragged', null, 'dragged'],
    ['the card under the pointer otherwise', 'e1', 'neighbour', 'e1'],
  ])('returns %s', (_name, overId, settledOverId, expected) => {
    const targetId = resolveDropTargetId(overId, 'dragged', settledOverId)

    expect(targetId).toBe(expected)
  })
})

describe('placeCard', () => {
  const dragged = makeCard('dragged', 'a0', 'todo')
  const crossColumn = { entryId: 'dragged', destColValue: 'done', isSameColumn: false, srcCards: [dragged] }

  it('puts a card entering a column between the card it is over and the one before', () => {
    const placed = placeCard({ ...crossColumn, overId: 'e2', destCards: [makeCard('e1', 'a1'), makeCard('e2', 'a2')] })

    expect(placed.axisValue).toBe('done')
    expect(placed.position > 'a1' && placed.position < 'a2').toBe(true)
  })

  it('puts a card dropped on the column background at the end', () => {
    const placed = placeCard({ ...crossColumn, overId: 'col:done', destCards: [makeCard('e1', 'a1'), makeCard('e2', 'a2')] })

    expect(placed.position > 'a2').toBe(true)
  })

  it('places a card between two cards that share a position after both of them', () => {
    const placed = placeCard({ ...crossColumn, overId: 'e2', destCards: [makeCard('e1', 'a1'), makeCard('e2', 'a1')] })

    expect(placed.position > 'a1').toBe(true)
  })

  it('keeps the axis value of a card reordered inside its column', () => {
    const srcCards = [dragged, makeCard('e1', 'a1', 'todo')]

    const placed = placeCard({ entryId: 'dragged', overId: 'e1', destColValue: 'todo', isSameColumn: true, srcCards, destCards: srcCards })

    expect(placed.axisValue).toBe('todo')
    expect(placed.position > 'a1').toBe(true)
  })
})
