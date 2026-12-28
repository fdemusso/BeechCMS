// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import { defineSeed } from '../engine/seeds/define-seed.js'
import { exportColumns, fromCsvCells, toCsvCells, toImportPayload, typeCsvRecord } from './row-mapping.js'

const MIXED_SEED = defineSeed({
  slug: 'articles',
  label: 'Article',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'category_id', label: 'Category', type: 'relation' },
    { id: 'br_03', alias: 'views', label: 'Views', type: 'number' },
    { id: 'br_04', alias: 'body', label: 'Body', type: 'richtext' },
    { id: 'br_05', alias: 'localized_note', label: 'Localized Note', type: 'text', localized: true },
  ],
})

describe('exportColumns', () => {
  it('puts the five system columns first, then scalar branch aliases, omitting non-flat ones', () => {
    const columns = exportColumns(MIXED_SEED)

    expect(columns).toEqual(['id', 'slug', 'status', 'created_at', 'updated_at', 'title', 'views'])
  })
})

describe('toCsvCells', () => {
  it('maps null, boolean, and number values to their CSV cell representation', () => {
    const cells = toCsvCells({ title: null, active: true, views: 42 }, ['title', 'active', 'views'])

    expect(cells).toEqual([null, 'true', '42'])
  })

  it('throws TypeError when a column value is an object or array', () => {
    expect(() => toCsvCells({ title: 'Hi', content: { type: 'doc' } }, ['title', 'content'])).toThrow(TypeError)
    expect(() => toCsvCells({ title: 'Hi', tags: ['a', 'b'] }, ['title', 'tags'])).toThrow(TypeError)
  })
})

describe('fromCsvCells', () => {
  it('rejects a row whose cell count does not match the column count', () => {
    const result = fromCsvCells(['title', 'views'], ['only-one'])

    expect(result.ok).toBe(false)
    expect(result.ok === false && result.code).toBe('column_count_mismatch')
  })

  it('leaves the key absent from the record for an empty cell', () => {
    const result = fromCsvCells(['title', 'views'], ['Hello', ''])

    expect(result.ok).toBe(true)
    expect(result.ok === true && Object.hasOwn(result.record, 'views')).toBe(false)
  })
})

describe('typeCsvRecord', () => {
  const stock = defineSeed({
    slug: 'stock',
    label: 'Stock',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_02', alias: 'quantity', label: 'Quantity', type: 'number' },
      { id: 'br_03', alias: 'available', label: 'Available', type: 'boolean' },
    ],
  })

  it('types number and boolean cells and leaves the others as text', () => {
    const record = typeCsvRecord(stock, { title: '12', quantity: '-4.5', available: 'false' })

    expect(record).toEqual({ title: '12', quantity: -4.5, available: false })
  })

  it('keeps a cell that is not of the field type, for validation to refuse', () => {
    const record = typeCsvRecord(stock, { quantity: 'many', available: 'yes' })

    expect(record).toEqual({ quantity: 'many', available: 'yes' })
  })
})

describe('toImportPayload', () => {
  it('leaves a null field out, as an empty CSV cell is', () => {
    const payload = toImportPayload({ title: 'Ada', note: null })

    expect(payload.data).toEqual({ title: 'Ada' })
  })


  it('strips engine-owned columns and lifts slug and status out of data', () => {
    const payload = toImportPayload({
      id: 'unwanted',
      created_at: 1,
      updated_at: 2,
      deleted_at: 3,
      slug: 'my-post',
      status: 'draft',
      title: 'Hello',
    })

    expect(payload).toEqual({ slug: 'my-post', status: 'draft', data: { title: 'Hello' } })
  })

  it('omits slug and status entirely when the record leaves them blank', () => {
    const payload = toImportPayload({ slug: '', title: 'Hello' })

    expect(payload).toEqual({ data: { title: 'Hello' } })
  })

  it('prevents prototype pollution and creates data with a null prototype', () => {
    const raw = JSON.parse('{"__proto__": {"polluted": true}, "constructor": "bad", "prototype": "bad", "title": "Safe"}')
    const payload = toImportPayload(raw)

    expect(Object.getPrototypeOf(payload.data)).toBeNull()
    expect(Object.hasOwn(payload.data, '__proto__')).toBe(false)
    expect(Object.hasOwn(payload.data, 'constructor')).toBe(false)
    expect(Object.hasOwn(payload.data, 'prototype')).toBe(false)
    expect((payload.data as any).polluted).toBeUndefined()
    expect(payload.data.title).toBe('Safe')
  })
})

