// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { mintRowIds, withPositionalRowIds } from './repeater-rows.js'
import type { IIdGenerator } from '../../common/id-generator.js'

function sequenceGenerator(): IIdGenerator {
  let last = 0
  return { uuid: () => `minted-${++last}`, isValid: (value): value is string => typeof value === 'string' }
}

describe('withPositionalRowIds', () => {
  it('gives rows without an id the ids row-0 and row-1', () => {
    const result = withPositionalRowIds([{ name: 'Anna' }, { name: 'Marco' }])

    expect(result).toEqual([{ _id: 'row-0', name: 'Anna' }, { _id: 'row-1', name: 'Marco' }])
  })

  it('keeps stored ids and gives a colliding row a free one', () => {
    const result = withPositionalRowIds([{ name: 'Anna' }, { _id: 'row-0', name: 'Marco' }])

    expect(result).toEqual([{ _id: 'row-0-1', name: 'Anna' }, { _id: 'row-0', name: 'Marco' }])
  })

  it('returns the same ids for the same stored content', () => {
    const stored = [{ name: 'Anna' }, { _id: 'row-0' }, { name: 'Marco' }]

    const result = withPositionalRowIds(stored)

    expect(result).toEqual(withPositionalRowIds(stored))
  })
})

describe('mintRowIds', () => {
  it('generates an id only for rows that have none', () => {
    const result = mintRowIds([{ _id: 'kept', name: 'Anna' }, { name: 'Marco' }], sequenceGenerator())

    expect(result).toEqual([{ _id: 'kept', name: 'Anna' }, { _id: 'minted-1', name: 'Marco' }])
  })

  it('passes non-object elements through and leaves the input untouched', () => {
    const rows = ['text', null, { name: 'Anna' }]

    const result = mintRowIds(rows, sequenceGenerator())

    expect(result).toEqual(['text', null, { _id: 'minted-1', name: 'Anna' }])
    expect(rows).toEqual(['text', null, { name: 'Anna' }])
  })
})
