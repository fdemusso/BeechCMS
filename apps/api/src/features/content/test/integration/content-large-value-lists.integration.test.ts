// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. Covers lists of values longer than the 100 bound parameters D1 allows
 * in one statement: list filters, tag membership, the order of tag options and the bulk removal of relations.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const VALUE_COUNT = 150
const values = Array.from({ length: VALUE_COUNT }, (_, index) => `v${String(index).padStart(3, '0')}`)
const targetId = (index: number) => `00000001-0000-4000-8000-${String(index).padStart(12, '0')}`

const targetSeed = defineSeed({
  slug: 'many_targets',
  label: 'Many Target',
  displayNameAlias: 'name',
  branches: [{ id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true }],
})

const itemSeed = defineSeed({
  slug: 'many_items',
  label: 'Many Item',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'topics', label: 'Topics', type: 'tags' },
    // Listed backwards, so their order is not the alphabetical one.
    { id: 'br_03', alias: 'stage', label: 'Stage', type: 'tags', multiple: false, options: ['v002', 'v001', 'v000'].map((value) => ({ value, color: '#3b82f6' })) },
    { id: 'br_04', alias: 'targets', label: 'Targets', type: 'relation', targetSeed: 'many_targets', multiple: true },
  ],
})

const ITEMS = '/api/content/many_items'

describe('content slice — lists of more than 100 values (real D1)', () => {
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    const harness = await createTestHarness({
      db: env.DB,
      seeds: [targetSeed, itemSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  async function createItem(body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(ITEMS, { slug: String(body.title), ...body })
    expect(created.status, await created.clone().text()).toBe(201)
    return (await created.json<{ id: string }>()).id
  }

  async function listTitles(query: Record<string, string>): Promise<string[]> {
    const response = await admin.get(`${ITEMS}?${new URLSearchParams(query)}`)
    expect(response.status, await response.clone().text()).toBe(200)
    const body = await response.json<{ items: Array<{ data: { title: string } }> }>()
    return body.items.map((item) => item.data.title)
  }

  // A kanban column sends the filter format of the engine.
  const engineFilter = (column: string, type: string, op: string, value: unknown) =>
    ({ kanbanAxis: 'br_03', filters: JSON.stringify([{ column, type, conditions: [{ op, value }] }]) })

  it.each([
    ['title', 'text', 'in', ['v000', 'v149']],
    ['topics', 'tags', 'has_any_tag', ['v000', 'v149']],
    ['title', 'text', 'not_in', ['other']],
  ])('filters %s (%s) by %s with 150 values', async (column, type, op, expected) => {
    await createItem({ title: 'v000', topics: ['v000'] })
    await createItem({ title: 'v149', topics: ['v149', 'other'] })
    await createItem({ title: 'other', topics: ['other'] })

    const titles = await listTitles(engineFilter(column, type, op, values))

    expect(titles.sort()).toEqual(expected)
  })

  it('has_all_tags matches only the entry that holds every tag', async () => {
    await createItem({ title: 'both', topics: ['v000', 'v001', 'v002'] })
    await createItem({ title: 'one', topics: ['v000'] })

    const titles = await listTitles(engineFilter('topics', 'tags', 'has_all_tags', ['v000', 'v001']))

    expect(titles).toEqual(['both'])
  })

  it('orders a single choice by the position of its options, then other values, then empty ones', async () => {
    for (const stage of ['v000', 'v002', 'v001']) await createItem({ title: stage, stage: [stage] })
    await createItem({ title: 'empty' })

    const titles = await listTitles({ sortBy: 'stage', sortOrder: 'asc' })

    expect(titles).toEqual(['v002', 'v001', 'v000', 'empty'])
  })

  it('removes 150 relations from an entry in one bulk edit and keeps the others', async () => {
    const insert = env.DB.prepare(`INSERT INTO content_many_targets (id, slug, status, name) VALUES (?, ?, 'published', ?)`)
    await env.DB.batch([...values, 'kept'].map((name, index) => insert.bind(targetId(index), name, name)))
    const id = await createItem({ title: 'related' })
    const relate = env.DB.prepare('INSERT INTO rel_many_items_targets (parent_id, target_id, position) VALUES (?, ?, ?)')
    await env.DB.batch([...values, 'kept'].map((_, index) => relate.bind(id, targetId(index), index)))

    const response = await admin.patch(`${ITEMS}/bulk`, {
      ids: [id],
      fields: { targets: { mode: 'remove', value: values.map((_, index) => targetId(index)) } },
    })

    expect(response.status, await response.clone().text()).toBe(200)
    expect(await response.json()).toEqual({ updated: 1, failed: [] })
    const { results } = await env.DB.prepare('SELECT target_id FROM rel_many_items_targets WHERE parent_id = ?').bind(id).all<{ target_id: string }>()
    expect(results.map((row) => row.target_id)).toEqual([targetId(VALUE_COUNT)])
  })

  it('reports an unexpected bulk failure without the text of the database', async () => {
    const id = await createItem({ title: 'broken' })
    await env.DB.exec(`CREATE TRIGGER many_items_broken BEFORE UPDATE ON content_many_items BEGIN SELECT RAISE(ABORT, 'internal table detail'); END`)
    try {
      const response = await admin.patch(`${ITEMS}/bulk`, { ids: [id], fields: { title: 'X' } })

      expect(response.status, await response.clone().text()).toBe(200)
      const body = await response.json<{ failed: Array<{ problem: { type: string; detail: string } }> }>()
      expect(body.failed.map(({ problem }) => [problem.type, problem.detail])).toEqual([['bulk-update-error', 'Database error']])
    } finally {
      await env.DB.exec('DROP TRIGGER many_items_broken')
    }
  })
})
