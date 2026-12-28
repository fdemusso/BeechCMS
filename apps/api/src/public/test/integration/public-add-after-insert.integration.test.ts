// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier. Once the entry is stored, the caller gets its 201: a later step that fails
 * neither changes the answer nor skips the steps after it. Real D1, with the failure injected in the database.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { CollectingExecutionContext, createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const formSeed = defineSeed({
  slug: 'resilient_forms',
  label: 'Resilient Form',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } }],
})

describe('public slice — failures after the insert (real D1)', () => {
  let harness: TestHarness
  let trusted: TestClient
  let executionCtx: CollectingExecutionContext

  async function count(table: string): Promise<number | undefined> {
    const row = await harness.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>()
    return row?.n
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [formSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM notifications').run()
    await harness.db.prepare('DELETE FROM activity_logs').run()
    await harness.db
      .prepare("CREATE TRIGGER fail_idempotency_store BEFORE UPDATE ON public_idempotency_keys BEGIN SELECT RAISE(ABORT, 'store unavailable'); END")
      .run()
    executionCtx = new CollectingExecutionContext()
    trusted = harness.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY }).withExecutionContext(executionCtx)
  })

  // The database outlives the test, so the injected failure must not.
  afterEach(async () => {
    vi.restoreAllMocks()
    await harness.db.prepare('DROP TRIGGER IF EXISTS fail_idempotency_store').run()
  })

  it('answers 201, and still notifies and logs, when the idempotency record cannot be stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await trusted.post('/api/v1/public/resilient_forms/add', { title: 'Hello' }, { headers: { 'Idempotency-Key': 'store-fails' } })
    await executionCtx.settle()

    expect(response.status).toBe(201)
    expect(await count('content_resilient_forms')).toBe(1)
    expect(await count('notifications')).toBe(1)
    expect(await count('activity_logs')).toBe(1)
  })

  it('answers 201 when an afterCreate hook throws on the stored entry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    __resetSeedRegistryCache()
    const hooked = await createTestHarness({
      db: env.DB,
      seeds: [formSeed],
      createApp: (authProviders) =>
        createBeechApp({ seeds: [], authProviders, hooks: { afterCreate: () => { throw new Error('hook failed') } } }),
    })
    const client = hooked.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY }).withExecutionContext(executionCtx)

    const response = await client.post('/api/v1/public/resilient_forms/add', { title: 'Hooked' })
    await executionCtx.settle()

    expect(response.status).toBe(201)
    expect(await count('content_resilient_forms')).toBe(1)
    expect(await count('notifications')).toBe(1)

    // The derived slug is taken now, so this entry is stored under a suffixed one.
    const second = await client.post('/api/v1/public/resilient_forms/add', { title: 'Hooked' })
    await executionCtx.settle()

    const stored = await harness.db.prepare('SELECT slug FROM content_resilient_forms WHERE slug <> ?').bind('hooked').first<{ slug: string }>()
    expect(stored?.slug).toMatch(/^hooked-[0-9a-f]{8}$/)
    expect(((await second.json()) as { slug: string }).slug).toBe(stored?.slug)
  })
})
