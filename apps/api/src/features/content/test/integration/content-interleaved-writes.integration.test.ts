// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. Covers two requests on the same entry whose statements interleave:
 * the second one runs, over HTTP and against the same real D1, right before a chosen statement of the first.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type BeechHooks } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const labelSeed = defineSeed({
  slug: 'race_labels',
  label: 'Race Label',
  displayNameAlias: 'name',
  branches: [{ id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true }],
})

const orderSeed = defineSeed({
  slug: 'race_orders',
  label: 'Race Order',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'labels', label: 'Labels', type: 'relation', targetSeed: 'race_labels', multiple: true },
  ],
})

const ORDERS = '/api/content/race_orders'
const LEDGER_PREFIX = '_deletion-ledger'

/** Real D1 that runs `action` once, right before the first statement matching `pattern` is executed. */
function interleavedD1(database: D1Database) {
  let pending: { pattern: RegExp; action: () => Promise<unknown> } | null = null

  async function beforeExecuting(sqls: string[]): Promise<void> {
    const current = pending
    if (!current || !sqls.some((sql) => current.pattern.test(sql))) return
    pending = null
    await current.action()
  }

  const originals = new WeakMap<object, { sql: string; statement: D1PreparedStatement }>()
  function wrap(sql: string, statement: D1PreparedStatement): D1PreparedStatement {
    const wrapped = new Proxy(statement, {
      get(target, property) {
        if (property === 'bind') return (...values: unknown[]) => wrap(sql, target.bind(...values))
        const member = Reflect.get(target, property, target)
        if (typeof member !== 'function') return member
        return async (...args: unknown[]) => {
          await beforeExecuting([sql])
          return member.apply(target, args)
        }
      },
    })
    originals.set(wrapped, { sql, statement })
    return wrapped
  }

  const db = new Proxy(database, {
    get(target, property) {
      if (property === 'prepare') return (sql: string) => wrap(sql, target.prepare(sql))
      if (property === 'batch') {
        return async (statements: D1PreparedStatement[]) => {
          const entries = statements.map((statement) => originals.get(statement) ?? { sql: '', statement })
          await beforeExecuting(entries.map((entry) => entry.sql))
          return target.batch(entries.map((entry) => entry.statement))
        }
      }
      const member = Reflect.get(target, property, target)
      return typeof member === 'function' ? member.bind(target) : member
    },
  })

  return {
    db,
    runBefore(pattern: RegExp, action: () => Promise<unknown>) {
      pending = { pattern, action }
    },
    /** False until the action ran: a test whose pattern matches nothing proves nothing. */
    hasRun: () => pending === null,
  }
}

describe('content slice — interleaved writes integration (real D1)', () => {
  const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
  let harness: TestHarness
  let admin: TestClient
  let hooks: BeechHooks
  let interleaving: ReturnType<typeof interleavedD1>

  beforeEach(async () => {
    __resetSeedRegistryCache()
    hooks = { afterDelete: vi.fn() }
    interleaving = interleavedD1(env.DB)
    harness = await createTestHarness({
      db: interleaving.db,
      seeds: [labelSeed, orderSeed],
      env: { MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, hooks }),
    })
    admin = await harness.asUser('admin')
  })

  async function createEntry(path: string, body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(path, body)
    expect(created.status).toBe(201)
    return (await created.json<{ id: string }>()).id
  }

  async function createTrashedOrder(slug: string): Promise<string> {
    const id = await createEntry(ORDERS, { title: 'Order', slug })
    expect((await admin.delete(`${ORDERS}/${id}`)).status).toBe(200)
    vi.mocked(hooks.afterDelete!).mockClear()
    return id
  }

  async function ledgerKeys(id: string): Promise<string[]> {
    const { objects } = await bucket.list({ prefix: LEDGER_PREFIX })
    return objects.map((object) => object.key).filter((key) => key.includes(id))
  }

  it('keeps an entry restored while its purge runs, and reconciliation does not erase it later', async () => {
    const id = await createTrashedOrder('purge-vs-restore')
    interleaving.runBefore(/^DELETE FROM content_race_orders/, () => admin.post(`${ORDERS}/${id}/restore`))

    const response = await admin.delete(`${ORDERS}/${id}?purge=true`)

    expect(interleaving.hasRun()).toBe(true)
    expect(response.status).toBe(404)
    expect(hooks.afterDelete).not.toHaveBeenCalled()
    expect(await ledgerKeys(id)).toEqual([])
    expect((await admin.post(`${ORDERS}/trash/reconcile`)).status).toBe(200)
    expect((await admin.get(`${ORDERS}/${id}`)).status).toBe(200)
  })

  it('answers 409 to a purge with If-Match whose entry is restored and trashed again meanwhile', async () => {
    const id = await createTrashedOrder('purge-vs-retrash')
    const row = await env.DB.prepare('SELECT updated_at FROM content_race_orders WHERE id = ?').bind(id).first<{ updated_at: number }>()
    interleaving.runBefore(/^DELETE FROM content_race_orders/, async () => {
      await admin.post(`${ORDERS}/${id}/restore`)
      await admin.delete(`${ORDERS}/${id}`)
    })

    const response = await admin.delete(`${ORDERS}/${id}?purge=true`, { headers: { 'If-Match': String(row?.updated_at) } })

    expect(interleaving.hasRun()).toBe(true)
    expect(response.status).toBe(409)
    expect(await ledgerKeys(id)).toEqual([])
    expect((await admin.post(`${ORDERS}/${id}/restore`)).status).toBe(200)
  })

  it('reports one of two simultaneous purges as not found and keeps the ledger event', async () => {
    const id = await createTrashedOrder('purge-vs-purge')
    interleaving.runBefore(/^DELETE FROM content_race_orders/, () => admin.delete(`${ORDERS}/${id}?purge=true`))

    const response = await admin.delete(`${ORDERS}/${id}?purge=true`)

    expect(interleaving.hasRun()).toBe(true)
    expect(response.status).toBe(404)
    expect(hooks.afterDelete).toHaveBeenCalledTimes(1)
    expect(await ledgerKeys(id)).toHaveLength(1)
  })

  it('reports one of two simultaneous deletions as not found and runs afterDelete once', async () => {
    const id = await createEntry(ORDERS, { title: 'Order', slug: 'delete-vs-delete' })
    interleaving.runBefore(/^UPDATE content_race_orders SET deleted_at = \?/, () => admin.delete(`${ORDERS}/${id}`))

    const response = await admin.delete(`${ORDERS}/${id}`)

    expect(interleaving.hasRun()).toBe(true)
    expect(response.status).toBe(404)
    expect(hooks.afterDelete).toHaveBeenCalledTimes(1)
  })

  it('answers 404 to a restore whose entry is purged meanwhile', async () => {
    const id = await createTrashedOrder('restore-vs-purge')
    interleaving.runBefore(/^UPDATE content_race_orders SET deleted_at = NULL/, () => admin.delete(`${ORDERS}/${id}?purge=true`))

    const response = await admin.post(`${ORDERS}/${id}/restore`)

    expect(interleaving.hasRun()).toBe(true)
    expect(response.status).toBe(404)
  })

  it('writes neither fields nor relations of an entry trashed while it is being saved', async () => {
    const kept = await createEntry('/api/content/race_labels', { name: 'Kept', slug: 'kept' })
    const late = await createEntry('/api/content/race_labels', { name: 'Late', slug: 'late' })
    const id = await createEntry(ORDERS, { title: 'Before', slug: 'save-vs-delete', labels: [kept] })
    interleaving.runBefore(/^UPDATE content_race_orders SET (?!deleted_at)/, () => admin.delete(`${ORDERS}/${id}`))

    const response = await admin.put(`${ORDERS}/${id}`, { title: 'After', labels: [late] })

    expect(interleaving.hasRun()).toBe(true)
    expect(response.status).toBe(404)
    const row = await env.DB.prepare('SELECT title FROM content_race_orders WHERE id = ?').bind(id).first<{ title: string }>()
    expect(row?.title).toBe('Before')
    const { results } = await env.DB.prepare('SELECT target_id FROM rel_race_orders_labels WHERE parent_id = ?').bind(id).all<{ target_id: string }>()
    expect(results.map((relation) => relation.target_id)).toEqual([kept])
  })

  it('keeps a draft save that arrives while the draft is being published', async () => {
    const id = await createEntry(ORDERS, { title: 'Live', slug: 'publish-vs-save', status: 'published' })
    expect((await admin.put(`${ORDERS}/${id}/draft`, { title: 'Read by publish' })).status).toBe(200)
    interleaving.runBefore(/^DELETE FROM content_race_orders_drafts/, () => admin.put(`${ORDERS}/${id}/draft`, { title: 'Saved meanwhile' }))

    const response = await admin.post(`${ORDERS}/${id}/draft/publish`)

    expect(interleaving.hasRun()).toBe(true)
    expect(response.status).toBe(409)
    const draft = await (await admin.get(`${ORDERS}/${id}/draft`)).json<{ data: { title: string } }>()
    expect(draft.data.title).toBe('Saved meanwhile')
    const live = await (await admin.get(`${ORDERS}/${id}`)).json<{ data: { title: string } }>()
    expect(live.data.title).toBe('Live')
  })

  it('keeps the draft of an entry trashed while it is being published', async () => {
    const id = await createEntry(ORDERS, { title: 'Live', slug: 'publish-vs-delete', status: 'published' })
    expect((await admin.put(`${ORDERS}/${id}/draft`, { title: 'Drafted' })).status).toBe(200)
    interleaving.runBefore(/^DELETE FROM content_race_orders_drafts/, () => admin.delete(`${ORDERS}/${id}`))

    const response = await admin.post(`${ORDERS}/${id}/draft/publish`)

    expect(interleaving.hasRun()).toBe(true)
    expect(response.status).toBe(404)
    const live = await env.DB.prepare('SELECT title FROM content_race_orders WHERE id = ?').bind(id).first<{ title: string }>()
    expect(live?.title).toBe('Live')
    const draft = await env.DB.prepare('SELECT title FROM content_race_orders_drafts WHERE entry_id = ?').bind(id).first<{ title: string }>()
    expect(draft?.title).toBe('Drafted')
  })

  it('takes the version of every write from the injected clock', async () => {
    const id = await createEntry(ORDERS, { title: 'Clock', slug: 'clock', status: 'published' })
    const version = async (table: string, key: string) =>
      (await env.DB.prepare(`SELECT updated_at FROM ${table} WHERE ${key} = ?`).bind(id).first<{ updated_at: number }>())?.updated_at
    harness.clock.advance(60_000)
    const savedAt = harness.clock.nowSeconds()
    await admin.put(`${ORDERS}/${id}`, { title: 'Saved' })
    const savedVersion = await version('content_race_orders', 'id')
    harness.clock.advance(60_000)
    await admin.put(`${ORDERS}/${id}/draft`, { title: 'Drafted' })
    const draftVersion = await version('content_race_orders_drafts', 'entry_id')
    harness.clock.advance(60_000)
    await admin.post(`${ORDERS}/${id}/draft/publish`)
    const publishedVersion = await version('content_race_orders', 'id')

    expect([savedVersion, draftVersion, publishedVersion]).toEqual([savedAt, savedAt + 60, savedAt + 120])
  })
})
