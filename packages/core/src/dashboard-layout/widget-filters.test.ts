// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import type { Branch, Seed } from '../engine/types.js'
import {
  checkWidgetFilter,
  comparableWidgetColumns,
  filterableWidgetColumns,
  formatRelativeDay,
  parseRelativeDay,
  widgetFilterKind,
  type WidgetFilter,
} from './widget-filters.js'

const field = (alias: string, type: Branch['type'], extra: Partial<Branch> = {}): Branch => ({
  id: `br_${alias}`,
  alias,
  label: alias,
  type,
  ...extra,
})

const products: Seed = {
  slug: 'products',
  label: 'Product',
  displayNameAlias: 'name',
  branches: [
    field('name', 'text'),
    field('stock', 'number'),
    field('minimum', 'number'),
    field('expires_on', 'date', { format: 'date' }),
    field('checked_at', 'date', { format: 'datetime' }),
    field('active', 'boolean'),
    field('labels', 'tags'),
    field('supplier', 'relation', { targetSeed: 'suppliers' }),
    field('related', 'relation', { targetSeed: 'products', multiple: true }),
    field('body', 'richtext'),
    field('meta', 'json'),
    field('rows', 'repeater'),
    field('info', 'group'),
    field('photo', 'file'),
    field('secret', 'text', { policies: { classification: 'confidential' } }),
    field('masked', 'number', { policies: { visibility: 'masked' } }),
    field('closed', 'number', { policies: { filter: false } }),
    field('margin', 'number', { policies: { visibility: 'hidden' } }),
  ],
}

const value = (column: string, op: WidgetFilter['op'], operand: string | number | boolean): WidgetFilter => ({
  column,
  op,
  compare: { kind: 'value', value: operand },
})
const date = (column: string, expression: string): WidgetFilter => ({
  column,
  op: 'lte',
  compare: { kind: 'date', expression },
})
const against = (column: string, other: string, op: WidgetFilter['op'] = 'lt'): WidgetFilter => ({
  column,
  op,
  compare: { kind: 'field', column: other },
})

describe('widgetFilterKind', () => {
  it('gives each filterable column its way of comparing and every other column none', () => {
    const columns = [...products.branches.map((branch) => branch.alias), 'id', 'slug', 'status', 'created_at', 'updated_at', 'deleted_at', 'ghost']

    const kinds = Object.fromEntries(columns.map((column) => [column, widgetFilterKind(products, column)]))

    expect(kinds).toEqual({
      name: 'text', stock: 'number', minimum: 'number', expires_on: 'day', checked_at: 'instant',
      active: 'boolean', labels: 'tags', supplier: 'text', related: null, body: null, meta: null, rows: null,
      info: null, photo: null, secret: null, masked: null, closed: null, margin: null,
      id: 'text', slug: 'text', status: 'text', created_at: 'instant', updated_at: 'instant', deleted_at: null, ghost: null,
    })
  })

  it('lists the fields before the system columns', () => {
    const columns = filterableWidgetColumns(products)

    expect(columns).toEqual([
      'name', 'stock', 'minimum', 'expires_on', 'checked_at', 'active', 'labels', 'supplier',
      'id', 'slug', 'status', 'created_at', 'updated_at',
    ])
  })

  it('never compares a calendar day with a moment', () => {
    const days = comparableWidgetColumns(products, 'expires_on')
    const moments = comparableWidgetColumns(products, 'checked_at')

    expect(days).toEqual([])
    expect(moments).toEqual(['created_at', 'updated_at'])
  })
})

describe('checkWidgetFilter', () => {
  it.each<[string, WidgetFilter]>([
    ['a number', value('stock', 'lt', 5)],
    ['a date', value('expires_on', 'eq', '2026-02-28')],
    ['a boolean', value('active', 'eq', false)],
    ['a tag', value('labels', 'contains', 'new')],
    ['a relative day', date('created_at', '{{today+7}}')],
    ['another field', against('stock', 'minimum')],
    ['emptiness', { column: 'name', op: 'is_empty' }],
  ])('accepts a filter on %s', (_label, filter) => {
    const issues = checkWidgetFilter(products, filter)

    expect(issues).toEqual([])
  })

  it.each<[string, WidgetFilter, string, string]>([
    ['no operand', { column: 'stock', op: 'eq' }, 'compare', 'missing_option'],
    ['an operand on emptiness', value('stock', 'is_empty', 1), 'compare', 'invalid_value'],
    ['an operator of another kind', value('active', 'gt', true), 'op', 'invalid_value'],
    ['a text for a number', value('stock', 'eq', '5'), 'compare.value', 'invalid_value'],
    ['a text for a boolean', value('active', 'eq', 'true'), 'compare.value', 'invalid_value'],
    ['an empty text', value('name', 'eq', ''), 'compare.value', 'missing_option'],
    ['a date that does not exist', value('expires_on', 'eq', '2026-02-30'), 'compare.value', 'invalid_value'],
    ['a date with a time', value('checked_at', 'eq', '2026-02-20T10:00:00Z'), 'compare.value', 'invalid_value'],
    ['a relative day on a number', date('stock', '{{today}}'), 'compare.kind', 'invalid_value'],
    ['the current instant', date('checked_at', '{{now}}'), 'compare.expression', 'invalid_value'],
    ['a field for tags', against('labels', 'name', 'contains'), 'compare.kind', 'invalid_value'],
    ['a field with contains', against('name', 'slug', 'contains'), 'compare.kind', 'invalid_value'],
    ['a field of another kind', against('stock', 'name'), 'compare.column', 'unusable_column'],
    ['the column itself', against('stock', 'stock'), 'compare.column', 'unusable_column'],
    ['a moment against a day', against('expires_on', 'created_at'), 'compare.column', 'unusable_column'],
    ['an unknown column', value('stok', 'eq', 1), 'column', 'unknown_column'],
    ['a column that cannot be filtered', value('body', 'eq', 'x'), 'column', 'unusable_column'],
  ])('refuses %s', (_label, filter, path, code) => {
    const issues = checkWidgetFilter(products, filter)

    expect(issues).toMatchObject([{ path, code }])
  })

  it('reports a hidden other field as unknown and never proposes it', () => {
    const issues = checkWidgetFilter(products, against('stock', 'margin'))

    expect(issues).toMatchObject([{ path: 'compare.column', code: 'unknown_column' }])
    expect(issues[0].expected).not.toContain('margin')
    expect(issues[0].suggestion).not.toBe('margin')
  })

  it('proposes the close column', () => {
    const issues = checkWidgetFilter(products, value('stok', 'eq', 1))

    expect(issues[0].suggestion).toBe('stock')
  })
})

describe('parseRelativeDay', () => {
  it('reads the offsets, with spaces', () => {
    const offsets = ['{{today}}', '{{today+7}}', '{{ today - 30 }}', '{{today-0}}', '{{today+9999}}'].map(parseRelativeDay)

    expect(offsets).toEqual([0, 7, -30, 0, 9999])
  })

  it('refuses anything else', () => {
    const offsets = ['{{now}}', '{{today+10000}}', 'today', '{{tomorrow}}', '{{today+}}', ''].map(parseRelativeDay)

    expect(offsets).toEqual([null, null, null, null, null, null])
  })

  it('reads back what it writes', () => {
    const written = [0, 7, -3].map(formatRelativeDay)

    expect(written).toEqual(['{{today}}', '{{today+7}}', '{{today-3}}'])
    expect(written.map(parseRelativeDay)).toEqual([0, 7, -3])
  })
})
