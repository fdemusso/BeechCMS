// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// @vitest-environment node

import { describe, expect, it } from 'vitest'
import type { Branch } from '@beechcms/core'
import type { KanbanCardDisplayModel } from '../types'
import { applyPendingMoves, type PendingMove } from './kanban-pending-cards'

const stage: Branch = { id: 'br_stage', alias: 'stage', label: 'Stage', type: 'text' }
const name: Branch = { id: 'br_name', alias: 'name', label: 'Name', type: 'text' }

function card(entryId: string, position: string | null): KanbanCardDisplayModel {
  return { entryId, title: entryId, axisValue: 'todo', position }
}

const to = (column: string, position: string): PendingMove => ({ destColValue: column, axisValue: column, position })

function cardsOf(
  cards: KanbanCardDisplayModel[],
  pending: [string, PendingMove][],
  colValue = 'todo',
  arriving: KanbanCardDisplayModel | null = null,
) {
  return applyPendingMoves({ cards, pending: new Map(pending), colValue, axisBranch: stage, arrivingCard: () => arriving })
}

describe('applyPendingMoves', () => {
  it('sorts by position and leaves cards without one at the end', () => {
    const cards = cardsOf([card('new', null), card('b', 'a2'), card('a', 'a1')], [])

    expect(cards.map((item) => item.entryId)).toEqual(['a', 'b', 'new'])
  })

  it('takes out a card dropped in another column', () => {
    const cards = cardsOf([card('a', 'a1'), card('b', 'a2')], [['a', to('done', 'a1')]])

    expect(cards.map((item) => item.entryId)).toEqual(['b'])
  })

  it('reorders a card dropped in its own column and marks it as pending', () => {
    const cards = cardsOf([card('a', 'a1'), card('b', 'a2')], [['a', to('todo', 'a3')]])

    expect(cards.map((item) => item.entryId)).toEqual(['b', 'a'])
    expect(cards[1]).toMatchObject({ isPending: true, position: 'a3' })
  })

  it('adds a card that arrives from another column where it was dropped', () => {
    const arriving = { ...card('c', 'z9'), title: 'Oak' }

    const cards = cardsOf([card('a', 'a1'), card('b', 'a3')], [['c', to('done', 'a2')]], 'done', arriving)

    expect(cards.map((item) => item.title)).toEqual(['a', 'Oak', 'b'])
    expect(cards[1]).toMatchObject({ isPending: true, position: 'a2', axisValue: 'done' })
  })

  it('names an arriving card by its id when its entry is not loaded', () => {
    const cards = cardsOf([], [['c', to('done', 'a2')]], 'done')

    expect(cards).toEqual([{ entryId: 'c', title: 'c', axisValue: 'done', position: 'a2', isPending: true }])
  })

  it('shows the new column in the slots that hold the column field, and only there', () => {
    const slots = { header: { branch: name, value: 'Oak' }, metadata: [{ branch: stage, value: 'todo' }] }

    const cards = cardsOf([{ ...card('a', 'a1'), slots }], [['a', to('done', 'a1')]], 'done')

    expect(cards[0].slots).toMatchObject({ header: { value: 'Oak' }, metadata: [{ value: 'done' }] })
  })
})
