// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { defineSeed, type WidgetFilter } from '@beechcms/core'
import { parseWidgetFilters, resolveWidgetFilters } from './widget-filter-resolver'

// Rule 3.5 exception: the canonical seeds have no day-only and instant date branches.
const contracts = defineSeed({
  slug: 'contracts',
  label: 'Contract',
  labelPlural: 'Contracts',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'expires_on', label: 'Expires on', type: 'date', format: 'date' },
    { id: 'br_03', alias: 'signed_at', label: 'Signed at', type: 'date', format: 'datetime' },
  ],
})

const utc = (iso: string) => Date.parse(iso) / 1000
const on = (column: string, day: string): WidgetFilter => ({ column, op: 'eq', compare: { kind: 'value', value: day } })
const NOON = { nowMs: Date.parse('2026-01-15T12:00:00Z'), timeZone: 'Europe/Rome' }

describe('resolveWidgetFilters', () => {
  it('reads a day-only column from midnight UTC to midnight UTC, whatever the site zone', () => {
    const [resolved] = resolveWidgetFilters([on('expires_on', '2026-01-15')], contracts, {
      ...NOON,
      timeZone: 'Pacific/Auckland',
    })

    expect(resolved).toEqual({
      column: 'expires_on',
      op: 'eq',
      range: { start: utc('2026-01-15T00:00:00Z'), end: utc('2026-01-16T00:00:00Z') },
    })
  })

  it('reads an instant column on the day of the site time zone', () => {
    const [resolved] = resolveWidgetFilters([on('signed_at', '2026-01-15')], contracts, NOON)

    expect(resolved).toMatchObject({ range: { start: utc('2026-01-14T23:00:00Z'), end: utc('2026-01-15T23:00:00Z') } })
  })

  it('takes today from the site zone when it is already tomorrow there', () => {
    // 23:30 UTC on the 14th is 00:30 on the 15th in Rome.
    const clock = { nowMs: Date.parse('2026-01-14T23:30:00Z'), timeZone: 'Europe/Rome' }
    const filter: WidgetFilter = { column: 'expires_on', op: 'lte', compare: { kind: 'date', expression: '{{today+7}}' } }

    const [resolved] = resolveWidgetFilters([filter], contracts, clock)

    expect(resolved).toMatchObject({ range: { start: utc('2026-01-22T00:00:00Z'), end: utc('2026-01-23T00:00:00Z') } })
  })

  it.each([
    ['spring forward, a 23 hour day', '2026-03-29', '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z'],
    ['fall back, a 25 hour day', '2026-10-25', '2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z'],
  ])('computes both ends from the zone at %s in Rome', (_label, day, start, end) => {
    const [resolved] = resolveWidgetFilters([on('signed_at', day)], contracts, NOON)

    expect(resolved).toMatchObject({ range: { start: utc(start), end: utc(end) } })
  })

  it('starts the day at its first instant where a clock change skips midnight', () => {
    // Santiago jumps from 00:00 to 01:00 on 6 September 2026.
    const clock = { ...NOON, timeZone: 'America/Santiago' }

    const [resolved] = resolveWidgetFilters([on('signed_at', '2026-09-06')], contracts, clock)

    expect(resolved).toMatchObject({ range: { start: utc('2026-09-06T04:00:00Z') } })
  })

  it('passes values, other fields and emptiness through', () => {
    const filters: WidgetFilter[] = [
      { column: 'title', op: 'contains', compare: { kind: 'value', value: 'lease' } },
      { column: 'signed_at', op: 'lt', compare: { kind: 'field', column: 'created_at' } },
      { column: 'title', op: 'is_empty' },
    ]

    const resolved = resolveWidgetFilters(filters, contracts, NOON)

    expect(resolved).toEqual([
      { column: 'title', op: 'contains', value: 'lease' },
      { column: 'signed_at', op: 'lt', otherColumn: 'created_at' },
      { column: 'title', op: 'is_empty' },
    ])
  })
})

describe('parseWidgetFilters', () => {
  it('reads no parameter as no filter', () => {
    const parsed = parseWidgetFilters(undefined)

    expect(parsed).toEqual({ ok: true, filters: [] })
  })

  it('names the filter that uses a removed operator', () => {
    const raw = JSON.stringify([{ column: 'title', op: 'is_empty' }, { column: 'title', op: 'like' }])

    const parsed = parseWidgetFilters(raw)

    expect(parsed).toMatchObject({ ok: false, detail: expect.stringContaining('filter 2, op') })
  })

  it.each([
    ['broken JSON', '[{'],
    ['an object', '{}'],
    ['eleven filters', JSON.stringify(Array.from({ length: 11 }, () => ({ column: 'title', op: 'is_empty' })))],
  ])('refuses %s', (_label, raw) => {
    const parsed = parseWidgetFilters(raw)

    expect(parsed.ok).toBe(false)
  })
})
