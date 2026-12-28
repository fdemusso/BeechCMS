// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — Idempotency-Key replay integration tier. Covers POST .../add retries against real D1:
 * the request fingerprint must identify the payload by meaning, not by the member order of JSON objects.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, generateTimeTrapToken } from '@beechcms/core'
import { createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { buildRequestFingerprint } from '../../validation/idempotency'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const publicJsonSeed = defineSeed({
  slug: 'public_json',
  label: 'Public Json',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } },
    { id: 'br_02', alias: 'settings', label: 'Settings', type: 'json', policies: { public: true } },
  ],
})

const repeaterSeed = defineSeed({
  slug: 'public_orders',
  label: 'Public Order',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } },
    { id: 'br_02', alias: 'lines', label: 'Lines', type: 'repeater', fields: [{ id: 'br_03', alias: 'item', label: 'Item', type: 'text' }], policies: { public: true } },
  ],
})

const PRIVACY_MASTER_KEY = 'test-master-key-32-chars-long!!'
const FISCAL_CODE = 'RSSMRA80A01H501U'

const protectedSeed = defineSeed({
  slug: 'protected_leads',
  label: 'Protected Lead',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } },
    { id: 'br_02', alias: 'fiscal_code', label: 'Fiscal Code', type: 'text', policies: { public: true, classification: 'confidential' } },
  ],
})

// Time-Trap tokens are single-use and their table outlives a test. A token minted as "now - N seconds" repeats an earlier
// test's t0 whenever the tests run N seconds apart, so the table is emptied before each test.
const TIME_TRAP_SECRET = 'idempotency-suite-time-trap-secret-0123456789'

describe('public slice — idempotent add (real D1)', () => {
  let harness: TestHarness
  let publicClient: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [publicJsonSeed, protectedSeed, repeaterSeed],
      env: { PUBLIC_TIME_TRAP_SECRET: TIME_TRAP_SECRET, PRIVACY_MASTER_KEY },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM public_time_trap_tokens').run()
    publicClient = harness.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY })
  })

  describe('POST /api/v1/public/:seed/add', () => {
    it('replays the cached 201 when a retry resends repeater rows that carry no _id', async () => {
      const headers = { 'Idempotency-Key': 'repeater-retry' }
      const payload = { title: 'Order', lines: [{ item: 'tyre' }, { item: 'rim' }] }
      const first = await publicClient.post('/api/v1/public/public_orders/add', payload, { headers })
      expect(first.status).toBe(201) // precondition
      const { id } = await first.json<{ id: string }>()

      const response = await publicClient.post('/api/v1/public/public_orders/add', payload, { headers })

      expect(response.status).toBe(201)
      expect((await response.json<{ id: string }>()).id).toBe(id)
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_orders').first<{ n: number }>()
      expect(row?.n).toBe(1)
    })

    it('answers 409 idempotency-key-conflict when a retry changes a row _id the caller sent', async () => {
      const headers = { 'Idempotency-Key': 'repeater-own-ids' }
      const first = await publicClient.post('/api/v1/public/public_orders/add', { title: 'Order', lines: [{ _id: 'line-a', item: 'tyre' }] }, { headers })
      expect(first.status).toBe(201) // precondition

      const response = await publicClient.post('/api/v1/public/public_orders/add', { title: 'Order', lines: [{ _id: 'line-b', item: 'tyre' }] }, { headers })

      expect(response.status).toBe(409)
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_orders').first<{ n: number }>()
      expect(row?.n).toBe(1)
    })

    it('replays the cached 201 when a retry reorders the members of a JSON object', async () => {
      const headers = { 'Idempotency-Key': 'reordered-json-retry' }
      const first = await publicClient.post('/api/v1/public/public_json/add', { title: 'Prefs', settings: { a: 1, nested: { x: true, y: [1, 2] } } }, { headers })
      expect(first.status).toBe(201) // precondition
      const { id } = await first.json<{ id: string }>()

      // Regression guard: the fingerprint hashed insertion-ordered JSON, so this equivalent retry got a 409.
      const response = await publicClient.post('/api/v1/public/public_json/add', { settings: { nested: { y: [1, 2], x: true }, a: 1 }, title: 'Prefs' }, { headers })

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      expect(body.id).toBe(id)
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_json').first<{ n: number }>()
      expect(row?.n).toBe(1)
    })

    it('keeps no submitted value in the stored record, and still replays the full response', async () => {
      const headers = { 'Idempotency-Key': 'protected-retry' }
      const payload = { title: 'Mario Rossi', fiscal_code: FISCAL_CODE }
      const first = await publicClient.post('/api/v1/public/protected_leads/add', payload, { headers })
      expect(first.status).toBe(201) // precondition
      const firstBody = await first.json<{ id: string; slug: string }>()

      const response = await publicClient.post('/api/v1/public/protected_leads/add', payload, { headers })

      expect(response.status).toBe(201)
      expect(await response.json()).toEqual(firstBody)
      const record = await harness.db
        .prepare('SELECT request_fingerprint, response_body FROM public_idempotency_keys WHERE idempotency_key = ?')
        .bind('protected-retry')
        .first<{ request_fingerprint: string; response_body: string }>()
      expect(JSON.parse(record?.response_body ?? '')).toEqual({ id: firstBody.id, slug: firstBody.slug })
      const plainFingerprint = await buildRequestFingerprint({ seedSlug: 'protected_leads', statusValue: 'draft', slug: null, data: payload })
      expect(record?.request_fingerprint).not.toBe(plainFingerprint)
    })

    it('replays a trashed entry as 201 with only its id and slug', async () => {
      const headers = { 'Idempotency-Key': 'trashed-entry-retry' }
      const first = await publicClient.post('/api/v1/public/public_json/add', { title: 'Prefs' }, { headers })
      expect(first.status).toBe(201) // precondition
      const { id, slug } = await first.json<{ id: string; slug: string }>()
      const admin = await harness.asUser('admin')
      expect((await admin.delete(`/api/content/public_json/${id}`)).status).toBe(200) // precondition

      const response = await publicClient.post('/api/v1/public/public_json/add', { title: 'Prefs' }, { headers })

      expect(response.status).toBe(201)
      const body = await response.json<{ data: Record<string, unknown> }>()
      expect(body.data).toEqual({ id, slug })
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_json').first<{ n: number }>()
      expect(row?.n).toBe(1)
    })

    it('answers 409 idempotency-key-conflict when a retry changes a nested JSON value', async () => {
      const headers = { 'Idempotency-Key': 'changed-json-retry' }
      const first = await publicClient.post('/api/v1/public/public_json/add', { title: 'Prefs', settings: { a: 1, nested: { y: [1, 2] } } }, { headers })
      expect(first.status).toBe(201) // precondition

      // Array order is data, so a reordered array is a different request.
      const response = await publicClient.post('/api/v1/public/public_json/add', { title: 'Prefs', settings: { a: 1, nested: { y: [2, 1] } } }, { headers })

      expect(response.status).toBe(409)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/idempotency-key-conflict')
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_json').first<{ n: number }>()
      expect(row?.n).toBe(1)
    })

    it('replays the cached 201 when an anonymous retry resends its already consumed Time-Trap token', async () => {
      const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 2)
      const anonymous = harness.anonymous()
      const headers = { 'Idempotency-Key': 'anonymous-lost-response-retry' }
      const first = await anonymous.post('/api/v1/public/public_json/add', { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers })
      expect(first.status).toBe(201) // precondition
      const { id } = await first.json<{ id: string }>()

      // Regression guard: the consumed-token check ran before the idempotency lookup, so the retry got a 422.
      const response = await anonymous.post('/api/v1/public/public_json/add', { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers })

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      expect(body.id).toBe(id)
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_json').first<{ n: number }>()
      expect(row?.n).toBe(1)
    })

    it('answers 422 time-trap-replayed when a consumed token is resent without a matching idempotent request', async () => {
      const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 3)
      const anonymous = harness.anonymous()
      const first = await anonymous.post('/api/v1/public/public_json/add', { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers: { 'Idempotency-Key': 'first-key' } })
      expect(first.status).toBe(201) // precondition

      const response = await anonymous.post('/api/v1/public/public_json/add', { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers: { 'Idempotency-Key': 'other-key' } })

      expect(response.status).toBe(422)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/time-trap-replayed')
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_json').first<{ n: number }>()
      expect(row?.n).toBe(1)
    })

    it('answers 409 idempotency-key-conflict when a consumed token is resent with a different payload under the same key', async () => {
      const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 4)
      const anonymous = harness.anonymous()
      const headers = { 'Idempotency-Key': 'changed-payload-key' }
      const first = await anonymous.post('/api/v1/public/public_json/add', { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers })
      expect(first.status).toBe(201) // precondition

      const response = await anonymous.post('/api/v1/public/public_json/add', { data: { title: 'Other' }, _timeTrapToken: token }, { headers })

      expect(response.status).toBe(409)
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_json').first<{ n: number }>()
      expect(row?.n).toBe(1)
    })
  })

  describe('POST /api/v1/public/:seed/add — one entry per Idempotency-Key', () => {
    const path = '/api/v1/public/public_json/add'
    const countEntries = async () => (await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_json').first<{ n: number }>())?.n
    const recordOf = (key: string) => harness.db
      .prepare('SELECT response_status, response_body FROM public_idempotency_keys WHERE idempotency_key = ?')
      .bind(key)
      .first<{ response_status: number; response_body: string }>()
    /** Turns a completed record back into the reservation of a request that has not finished, made `age` seconds ago. */
    const reopen = (key: string, id: string, age: number) => harness.db
      .prepare('UPDATE public_idempotency_keys SET response_status = 0, response_body = ?, created_at = ? WHERE idempotency_key = ?')
      .bind(JSON.stringify({ id }), harness.clock.nowSeconds() - age, key)
      .run()

    async function submitted(key: string) {
      const first = await publicClient.post(path, { title: 'Prefs' }, { headers: { 'Idempotency-Key': key } })
      expect(first.status).toBe(201)
      return first.json<{ id: string; slug: string }>()
    }

    it('saves one entry when two identical requests arrive at the same time', async () => {
      const headers = { 'Idempotency-Key': 'simultaneous' }

      const responses = await Promise.all([
        publicClient.post(path, { title: 'Prefs' }, { headers }),
        publicClient.post(path, { title: 'Prefs' }, { headers }),
      ])

      for (const response of responses) expect([201, 409]).toContain(response.status)
      expect(responses.map((response) => response.status)).toContain(201)
      expect(await countEntries()).toBe(1)
    })

    it('answers the losing anonymous double submit without reporting its token as replayed', async () => {
      const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 5)
      const anonymous = harness.anonymous()
      const headers = { 'Idempotency-Key': 'anonymous-double-click' }

      const responses = await Promise.all([
        anonymous.post(path, { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers }),
        anonymous.post(path, { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers }),
      ])

      for (const response of responses) expect([201, 409]).toContain(response.status)
      expect(await countEntries()).toBe(1)
    })

    it('answers 409 idempotency-in-progress with Retry-After while the first request is unfinished', async () => {
      const { id } = await submitted('unfinished')
      await reopen('unfinished', id, 5)

      const response = await publicClient.post(path, { title: 'Prefs' }, { headers: { 'Idempotency-Key': 'unfinished' } })

      expect(response.status).toBe(409)
      expect(response.headers.get('Retry-After')).toBe('1')
      expect((await response.json<{ type: string }>()).type).toBe('https://beechcms.dev/problems/idempotency-in-progress')
      expect(await countEntries()).toBe(1)
    })

    it('answers 409 idempotency-key-conflict when another payload uses the key of an abandoned reservation', async () => {
      const { id } = await submitted('abandoned-other-payload')
      await reopen('abandoned-other-payload', id, 120)

      const response = await publicClient.post(path, { title: 'Other' }, { headers: { 'Idempotency-Key': 'abandoned-other-payload' } })

      expect(response.status).toBe(409)
      expect((await response.json<{ type: string }>()).type).toBe('https://beechcms.dev/problems/idempotency-key-conflict')
      expect(await countEntries()).toBe(1)
    })

    it('saves the entry under the reserved id when the request that reserved it never did', async () => {
      const { id } = await submitted('died-before-insert')
      await harness.db.prepare('DELETE FROM content_public_json').run()
      await reopen('died-before-insert', id, 61)

      const response = await publicClient.post(path, { title: 'Prefs' }, { headers: { 'Idempotency-Key': 'died-before-insert' } })

      expect(response.status).toBe(201)
      expect((await response.json<{ id: string }>()).id).toBe(id)
      expect((await recordOf('died-before-insert'))?.response_status).toBe(201)
      expect(await countEntries()).toBe(1)
    })

    it('answers 201 with the saved entry when the request that reserved the id saved it and then stopped', async () => {
      const saved = await submitted('died-after-insert')
      await reopen('died-after-insert', saved.id, 61)

      const response = await publicClient.post(path, { title: 'Prefs' }, { headers: { 'Idempotency-Key': 'died-after-insert' } })

      expect(response.status).toBe(201)
      expect(await response.json()).toMatchObject({ id: saved.id, slug: saved.slug })
      expect((await recordOf('died-after-insert'))?.response_status).toBe(201)
      expect(await countEntries()).toBe(1)
    })

    it('releases the key when the submission is refused without being saved', async () => {
      const taken = await publicClient.post(path, { title: 'Prefs', slug: 'taken' })
      expect(taken.status).toBe(201) // precondition

      const response = await publicClient.post(path, { title: 'Prefs', slug: 'taken' }, { headers: { 'Idempotency-Key': 'refused' } })

      expect(response.status).toBe(409)
      expect(await recordOf('refused')).toBeNull()
      expect(await countEntries()).toBe(1)
    })

    it('accepts a consumed token from the retry that takes over the matching reservation', async () => {
      const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 6)
      const anonymous = harness.anonymous()
      const headers = { 'Idempotency-Key': 'consumed-and-abandoned' }
      const first = await anonymous.post(path, { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers })
      expect(first.status).toBe(201) // precondition
      const { id } = await first.json<{ id: string }>()
      await harness.db.prepare('DELETE FROM content_public_json').run()
      await reopen('consumed-and-abandoned', id, 61)

      const response = await anonymous.post(path, { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers })

      expect(response.status).toBe(201)
      expect((await response.json<{ id: string }>()).id).toBe(id)
      expect(await countEntries()).toBe(1)
    })

    it('leaves no reservation behind when a consumed token comes with a new key', async () => {
      const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 7)
      const anonymous = harness.anonymous()
      const first = await anonymous.post(path, { data: { title: 'Prefs' }, _timeTrapToken: token })
      expect(first.status).toBe(201) // precondition

      const response = await anonymous.post(path, { data: { title: 'Prefs' }, _timeTrapToken: token }, { headers: { 'Idempotency-Key': 'fresh-key' } })

      expect(response.status).toBe(422)
      expect(await recordOf('fresh-key')).toBeNull()
      expect(await countEntries()).toBe(1)
    })
  })
})
