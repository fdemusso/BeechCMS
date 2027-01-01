// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier. A honeypot name the content type declares as a field is an ordinary field
 * of that content type; every other honeypot name still refuses the submission.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, generateTimeTrapToken } from '@beechcms/core'
import { createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const TIME_TRAP_SECRET = 'honeypot-suite-time-trap-secret-0123456789'
const ADD_PATH = '/api/v1/public/people_forms/add'

const peopleSeed = defineSeed({
  slug: 'people_forms',
  label: 'Person',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } },
    { id: 'br_02', alias: 'middle_name', label: 'Middle name', type: 'text', policies: { public: true } },
  ],
})

describe('public slice — honeypot names that are fields (real D1)', () => {
  let harness: TestHarness
  let visitor: TestClient
  let token: string

  async function storedMiddleNames(): Promise<Array<string | null>> {
    const rows = await harness.db.prepare('SELECT middle_name FROM content_people_forms').all<{ middle_name: string | null }>()
    return rows.results.map((row) => row.middle_name)
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [peopleSeed],
      env: { PUBLIC_TIME_TRAP_SECRET: TIME_TRAP_SECRET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM public_time_trap_tokens').run()
    visitor = harness.anonymous()
    token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 2)
  })

  it('stores a declared field that carries a honeypot name', async () => {
    const response = await visitor.post(ADD_PATH, { data: { title: 'Ada', middle_name: 'King' }, _timeTrapToken: token })

    expect(response.status).toBe(201)
    expect(await storedMiddleNames()).toEqual(['King'])
  })

  it('stores that field from a secret-key body without a data wrapper', async () => {
    const trusted = visitor.withHeaders({ 'X-API-Key': TEST_SECRET_KEY })

    const response = await trusted.post(ADD_PATH, { title: 'Ada', middle_name: 'King' })

    expect(response.status).toBe(201)
    expect(await storedMiddleNames()).toEqual(['King'])
  })

  it('writes no activity log row for a honeypot submission that carries no time-trap token', async () => {
    const response = await visitor.post(ADD_PATH, { data: { title: 'Ada' }, website_url: 'http://bot.example' })

    expect(response.status).toBe(422)
    expect((await response.json<{ type: string }>()).type).toContain('time-trap-missing')
    const logged = await harness.db.prepare("SELECT COUNT(*) AS n FROM activity_logs WHERE entity_id = 'honeypot_trap'").first<{ n: number }>()
    expect(logged?.n).toBe(0)
  })

  it('accepts null on an optional field', async () => {
    const response = await visitor.post(ADD_PATH, { data: { title: 'Ada', middle_name: null }, _timeTrapToken: token })

    expect(response.status).toBe(201)
    expect(await storedMiddleNames()).toEqual([null])
  })

  it('still answers 422 honeypot-triggered for a honeypot name the content type does not declare', async () => {
    const response = await visitor.post(ADD_PATH, { data: { title: 'Ada' }, website_url: 'http://bot.example', _timeTrapToken: token })

    expect(response.status).toBe(422)
    expect((await response.json<{ type: string }>()).type).toContain('honeypot-triggered')
    expect(await storedMiddleNames()).toEqual([])
  })
})
