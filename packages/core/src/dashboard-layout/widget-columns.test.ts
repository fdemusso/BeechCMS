// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import type { Seed } from '../engine/types.js'
import { isWidgetColumnExposed, isWidgetColumnUsable, usableWidgetColumns } from './widget-columns.js'

const products: Seed = {
  slug: 'products',
  label: 'Product',
  displayNameAlias: 'name',
  branches: [
    { id: 'br_name', alias: 'name', label: 'Name', type: 'text' },
    { id: 'br_price', alias: 'price', label: 'Price', type: 'number' },
    { id: 'br_due', alias: 'due', label: 'Due', type: 'date' },
    { id: 'br_body', alias: 'body', label: 'Body', type: 'richtext' },
    { id: 'br_cost', alias: 'cost', label: 'Cost', type: 'number', policies: { classification: 'confidential' } },
    { id: 'br_secret', alias: 'secret', label: 'Secret', type: 'text', policies: { visibility: 'hidden' } },
    { id: 'br_phone', alias: 'phone', label: 'Phone', type: 'text', policies: { visibility: 'masked' } },
  ],
}

describe('isWidgetColumnUsable', () => {
  it('the number role accepts number fields and refuses text and system columns', () => {
    const result = ['price', 'name', 'created_at'].map((alias) => isWidgetColumnUsable(products, alias, 'number'))

    expect(result).toEqual([true, false, false])
  })

  it('the date role accepts date fields and timestamps and refuses other columns', () => {
    const result = ['due', 'updated_at', 'status', 'name'].map((alias) => isWidgetColumnUsable(products, alias, 'date'))

    expect(result).toEqual([true, true, false, false])
  })

  it('the group and match roles accept plain fields and system columns and refuse rich text', () => {
    const result = (['group', 'match'] as const).map((role) =>
      ['name', 'status', 'body'].map((alias) => isWidgetColumnUsable(products, alias, role)),
    )

    expect(result).toEqual([
      [true, true, false],
      [true, true, false],
    ])
  })

  it('the display role accepts exposed fields and refuses system columns', () => {
    const result = ['body', 'id'].map((alias) => isWidgetColumnUsable(products, alias, 'display'))

    expect(result).toEqual([true, false])
  })

  it('the sort role accepts system columns and sortable fields and refuses encrypted ones', () => {
    const result = ['id', 'price', 'cost'].map((alias) => isWidgetColumnUsable(products, alias, 'sort'))

    expect(result).toEqual([true, true, false])
  })

  it('an encrypted field is refused for numbers, grouping and matching', () => {
    const result = (['number', 'group', 'match'] as const).map((role) => isWidgetColumnUsable(products, 'cost', role))

    expect(result).toEqual([false, false, false])
  })
})

describe('isWidgetColumnExposed', () => {
  it('hidden, masked and missing fields are not exposed', () => {
    const result = ['secret', 'phone', 'ghost'].map((alias) => isWidgetColumnExposed(products, alias))

    expect(result).toEqual([false, false, false])
  })
})

describe('usableWidgetColumns', () => {
  it('lists system columns before the fields that fit the role', () => {
    const result = usableWidgetColumns(products, 'date')

    expect(result).toEqual(['created_at', 'updated_at', 'due'])
  })
})
