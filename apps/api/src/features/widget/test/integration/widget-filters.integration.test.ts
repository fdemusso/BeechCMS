// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Widget slice — integration tier. The `filters` of `/list`, `/aggregate`, `/growth`, `/timeseries` and
 * `/distribution` against real D1: what each operator selects, how days are read, and what is refused. Also what the
 * slices of `/distribution` measure.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type WidgetFilter } from '@beechcms/core'
import { CANONICAL_SEEDS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

// Rule 3.5 exception: the canonical seeds have no date, localized or hidden branch.
const stockSeed = defineSeed({
  slug: 'wf_items',
  label: 'wf_items',
  labelPlural: 'wf_items',
  displayNameAlias: 'name',
  branches: [
    { id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'stock', label: 'Stock', type: 'number' },
    { id: 'br_03', alias: 'minimum', label: 'Minimum', type: 'number' },
    { id: 'br_04', alias: 'expires_on', label: 'Expires on', type: 'date', format: 'date' },
    { id: 'br_05', alias: 'checked_at', label: 'Checked at', type: 'date', format: 'datetime' },
    { id: 'br_06', alias: 'active', label: 'Active', type: 'boolean' },
    { id: 'br_07', alias: 'labels', label: 'Labels', type: 'tags' },
    { id: 'br_08', alias: 'color', label: 'Color', type: 'text', localized: true },
    { id: 'br_09', alias: 'code', label: 'Code', type: 'text' },
    { id: 'br_10', alias: 'sku', label: 'Sku', type: 'text' },
    { id: 'br_11', alias: 'margin', label: 'Margin', type: 'number', policies: { visibility: 'hidden' } },
    // Also the name of a json_each column.
    { id: 'br_12', alias: 'type', label: 'Type', type: 'text' },
  ],
})

// Noon on 26 March: "today+7" is 2 April, on the other side of the Europe/Rome clock change.
const NOW_MS = Date.UTC(2026, 2, 26, 12)

const value = (column: string, op: WidgetFilter['op'], operand: string | number | boolean): WidgetFilter => ({
  column,
  op,
  compare: { kind: 'value', value: operand },
})
const day = (column: string, op: WidgetFilter['op'], expression: string): WidgetFilter => ({
  column,
  op,
  compare: { kind: 'date', expression },
})
const field = (column: string, op: WidgetFilter['op'], other: string): WidgetFilter => ({
  column,
  op,
  compare: { kind: 'field', column: other },
})

const ITEMS = [
  {
    name: 'bolt', stock: 2, minimum: 5, expires_on: '2026-04-02', checked_at: '2026-03-25T23:30:00Z',
    active: true, labels: ['metal'], color: { it: 'rosso', en: 'red' }, code: 'A_1', sku: 'A_1',
  },
  {
    name: 'nut', stock: 5, minimum: 5, expires_on: '2026-04-03', checked_at: '2026-03-26T23:30:00Z',
    active: false, labels: ['metal', 'small'], color: { it: 'blu', en: 'blue' }, code: 'AB1', sku: 'x',
  },
  { name: 'glue', stock: 9, expires_on: '2026-03-20', active: true, labels: [], code: '', sku: '' },
  { name: 'tape', minimum: 1 },
]

interface ListBody {
  entries: Array<{ name: string }>
  total: number
}

describe('widget slice — filters (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [...CANONICAL_SEEDS, stockSeed],
      nowMs: NOW_MS,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    // site_settings is never reset by the harness; the default time zone is Europe/Rome.
    await harness.db.prepare('DELETE FROM site_settings').run()
    const configured = await admin.put('/api/settings', { locales: ['it', 'en'], defaultLocale: 'it' })
    if (configured.status !== 200) throw new Error(`settings update returned ${configured.status}`)
    for (const item of ITEMS) {
      const created = await admin.post('/api/content/wf_items', { slug: item.name, ...item })
      if (created.status !== 201) throw new Error(`create returned ${created.status}: ${await created.text()}`)
    }
  })

  const query = (filters: WidgetFilter[], extra: Record<string, string> = {}) =>
    new URLSearchParams({ ...extra, filters: JSON.stringify(filters) }).toString()

  const list = (filters: WidgetFilter[]) => admin.get(`/api/widget/list/wf_items?${query(filters, { limit: '100' })}`)

  const aggregate = (filters: WidgetFilter[], formula: object) =>
    admin.get(`/api/widget/aggregate/wf_items?${query(filters, { formula: JSON.stringify(formula), window: 'all' })}`)

  async function names(filters: WidgetFilter[]): Promise<string[]> {
    const response = await list(filters)
    if (response.status !== 200) throw new Error(`list returned ${response.status}: ${await response.text()}`)
    const { entries } = await response.json<ListBody>()
    return entries.map((entry) => entry.name).sort()
  }

  async function selections(cases: Array<[WidgetFilter, string[]]>): Promise<Array<[WidgetFilter, string[]]>> {
    const results: Array<[WidgetFilter, string[]]> = []
    for (const [filter] of cases) results.push([filter, await names([filter])])
    return results
  }

  it('selects with each operator of text, number, boolean and tags', async () => {
    const cases: Array<[WidgetFilter, string[]]> = [
      [value('name', 'eq', 'nut'), ['nut']],
      [value('name', 'contains', 'l'), ['bolt', 'glue']],
      [value('code', 'contains', 'A_'), ['bolt']],
      [value('status', 'eq', 'draft'), ['bolt', 'glue', 'nut', 'tape']],
      [{ column: 'code', op: 'is_empty' }, ['glue', 'tape']],
      [{ column: 'code', op: 'is_not_empty' }, ['bolt', 'nut']],
      [value('stock', 'eq', 5), ['nut']],
      [value('stock', 'gt', 5), ['glue']],
      [value('stock', 'gte', 5), ['glue', 'nut']],
      [value('stock', 'lt', 5), ['bolt']],
      [value('stock', 'lte', 5), ['bolt', 'nut']],
      [{ column: 'stock', op: 'is_empty' }, ['tape']],
      [value('active', 'eq', true), ['bolt', 'glue']],
      [value('active', 'eq', false), ['nut']],
      [value('labels', 'contains', 'small'), ['nut']],
      [{ column: 'labels', op: 'is_empty' }, ['glue', 'tape']],
    ]

    const results = await selections(cases)

    expect(results).toEqual(cases)
  })

  it('selects days of a day column and, in the site time zone, of an instant column', async () => {
    const cases: Array<[WidgetFilter, string[]]> = [
      [value('expires_on', 'eq', '2026-04-02'), ['bolt']],
      [value('expires_on', 'lt', '2026-04-02'), ['glue']],
      [value('expires_on', 'lte', '2026-04-02'), ['bolt', 'glue']],
      [value('expires_on', 'gt', '2026-04-02'), ['nut']],
      [value('expires_on', 'gte', '2026-04-02'), ['bolt', 'nut']],
      // 23:30 UTC is already the next day in Rome.
      [day('checked_at', 'eq', '{{today}}'), ['bolt']],
      [day('checked_at', 'gt', '{{today}}'), ['nut']],
    ]

    const results = await selections(cases)

    expect(results).toEqual(cases)
  })

  it('includes the seventh day and leaves out the eighth for "within 7 days"', async () => {
    const filters = [day('expires_on', 'gte', '{{today}}'), day('expires_on', 'lte', '{{today+7}}')]

    const result = await names(filters)

    expect(result).toEqual(['bolt'])
  })

  it('compares two fields and never matches a missing or empty one', async () => {
    const cases: Array<[WidgetFilter, string[]]> = [
      [field('stock', 'lt', 'minimum'), ['bolt']],
      [field('stock', 'lte', 'minimum'), ['bolt', 'nut']],
      [field('stock', 'gt', 'minimum'), []],
      [field('code', 'eq', 'sku'), ['bolt']],
    ]

    const results = await selections(cases)

    expect(results).toEqual(cases)
  })

  it('compares a translatable field in the default language', async () => {
    const result = [await names([value('color', 'eq', 'rosso')]), await names([value('color', 'eq', 'red')])]

    expect(result).toEqual([['bolt'], []])
  })

  it('counts in the number the rows the table shows', async () => {
    const filters = [value('labels', 'contains', 'metal'), field('stock', 'lte', 'minimum')]

    const responses = [await list(filters), await aggregate(filters, { op: 'count' })]

    expect(responses.map((response) => response.status)).toEqual([200, 200])
    expect((await responses[0].json<ListBody>()).total).toBe(2)
    expect((await responses[1].json<{ value: number }>()).value).toBe(2)
  })

  it('computes sum and countWhere inside the filtered entries', async () => {
    const filters = [value('stock', 'lte', 5)]

    const responses = [
      await aggregate(filters, { op: 'sum', column: 'stock' }),
      await aggregate(filters, { op: 'countWhere', column: 'active', value: true }),
    ]

    const bodies = await Promise.all(responses.map((response) => response.json<{ value: number }>()))
    expect(bodies.map((body) => body.value)).toEqual([7, 1])
  })

  it('filters both periods of growth', async () => {
    // SQL time windows run on the database clock, so the previous month is set from it.
    await harness.db
      .prepare(
        "UPDATE content_wf_items SET created_at = CASE WHEN name IN ('nut', 'glue') " +
          "THEN unixepoch('now', '-45 days') ELSE unixepoch('now') END",
      )
      .run()
    const search = query([value('stock', 'lte', 5)], { formula: JSON.stringify({ op: 'count' }), window: 'month' })

    const response = await admin.get(`/api/widget/growth/wf_items?${search}`)

    expect(response.status).toBe(200)
    expect(await response.json<{ current: number; previous: number }>()).toMatchObject({ current: 1, previous: 1 })
  })

  it('answers 400 to a filter it cannot apply, on every route', async () => {
    const refused = [
      JSON.stringify([{ column: 'stock', op: '>', compare: { kind: 'value', value: 1 } }]),
      JSON.stringify([value('ghost', 'eq', 1)]),
      JSON.stringify([value('margin', 'gt', 1)]),
      JSON.stringify([field('stock', 'lt', 'margin')]),
    ]

    const statuses: number[] = []
    for (const filters of refused) {
      for (const route of ['list', 'aggregate', 'growth', 'timeseries', 'distribution']) {
        const search = new URLSearchParams({ column: 'name', formula: JSON.stringify({ op: 'count' }), filters }).toString()
        statuses.push((await admin.get(`/api/widget/${route}/wf_items?${search}`)).status)
      }
    }

    expect(statuses).toEqual(Array.from({ length: 20 }, () => 400))
  })

  it('timeseries plots only the entries the filters select', async () => {
    const formula = JSON.stringify({ op: 'max', column: 'stock' })

    const response = await admin.get(
      `/api/widget/timeseries/wf_items?${query([value('stock', 'lt', 9)], { formula, window: 'all' })}`,
    )

    expect(response.status).toBe(200)
    const { points } = await response.json<{ points: Array<{ value: number }> }>()
    expect(points.map((point) => point.value)).toEqual([5])
  })

  it('distribution counts the values past the limit in its total', async () => {
    const [plain, tags] = await Promise.all([
      admin.get('/api/widget/distribution/wf_items?column=name&limit=1'),
      admin.get('/api/widget/distribution/wf_items?column=labels&limit=1'),
    ])

    expect(await plain.json()).toMatchObject({ slices: [{ value: 1 }], total: 4 })
    expect(await tags.json()).toEqual({ slices: [{ label: 'metal', value: 2 }], total: 3 })
  })

  it('distribution sums a field over the entries the filters select, and drops the slices worth zero', async () => {
    const formula = JSON.stringify({ op: 'sum', column: 'stock' })

    const [byLabel, byName] = await Promise.all([
      admin.get(`/api/widget/distribution/wf_items?${query([{ column: 'type', op: 'is_empty' }], { formula, column: 'labels' })}`),
      admin.get(`/api/widget/distribution/wf_items?${query([value('name', 'contains', 't')], { formula, column: 'name' })}`),
    ])

    expect(await byLabel.json()).toEqual({ slices: [{ label: 'metal', value: 7 }, { label: 'small', value: 5 }], total: 12 })
    expect(await byName.json()).toEqual({ slices: [{ label: 'nut', value: 5 }, { label: 'bolt', value: 2 }], total: 7 })
  })
})
