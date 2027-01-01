// @vitest-environment node
// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { findCachedEntry, movedEntry, withCardFirst, withCardPositions, withoutCard, type KanbanColumnPages } from './kanban-cache'

function makeEntry(id: string) {
  return { id, slug: null, status: 'published', data: { title: id }, created_at: null, updated_at: null, position: 'a0' }
}

function makeColumn(...pages: string[][]): KanbanColumnPages {
  const total = pages.flat().length
  return {
    pageParams: pages.map((_, i) => i),
    pages: pages.map((ids, page) => ({ items: ids.map(makeEntry), total, page, limit: 20, relations: {}, relationAvatars: {} })),
  }
}

const idsOf = (column: KanbanColumnPages) => column.pages.map((page) => page.items.map((item) => item.id))
const totalsOf = (column: KanbanColumnPages) => column.pages.map((page) => page.total)

describe('withCardPositions', () => {
  it('changes only the listed cards and keeps the order of the items', () => {
    const column = withCardPositions(makeColumn(['e1', 'e2']), new Map([['e1', 'a5']]))

    expect(column.pages[0].items).toEqual([{ ...makeEntry('e1'), position: 'a5' }, makeEntry('e2')])
  })
})

describe('withoutCard', () => {
  it('removes the card and lowers the total of every page', () => {
    const column = withoutCard(makeColumn(['e1', 'e2'], ['e3']), 'e3')

    expect(idsOf(column)).toEqual([['e1', 'e2'], []])
    expect(totalsOf(column)).toEqual([2, 2])
  })
})

describe('withCardFirst', () => {
  it('adds the card at the top of the first page only', () => {
    const column = withCardFirst(makeColumn(['e1'], ['e2']), makeEntry('new'))

    expect(idsOf(column)).toEqual([['new', 'e1'], ['e2']])
    expect(totalsOf(column)).toEqual([3, 2])
  })
})

describe('findCachedEntry', () => {
  it('finds an entry past the first page and past an empty cache', () => {
    const found = findCachedEntry([undefined, makeColumn(['e1'], ['e2'])], 'e2')

    expect(found?.id).toBe('e2')
  })
})

describe('movedEntry', () => {
  const move = { entryId: 'e1', position: 'a7', axisAlias: 'stage', axisValue: 'done' }

  it('keeps the other fields of the cached entry', () => {
    const entry = movedEntry(makeEntry('e1'), move)

    expect(entry).toEqual({ ...makeEntry('e1'), position: 'a7', stage: 'done', data: { title: 'e1', stage: 'done' } })
  })

  it('holds only what the move set when the entry is not cached', () => {
    const entry = movedEntry(undefined, move)

    expect(entry).toEqual({ id: 'e1', position: 'a7', stage: 'done', data: { stage: 'done' } })
  })
})
