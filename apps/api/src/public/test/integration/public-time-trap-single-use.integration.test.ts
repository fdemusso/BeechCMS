// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier. A Time-Trap token buys one anonymous submission: it is accepted only
 * in the form the server issued it, which is the form the used-token store is keyed on.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, generateTimeTrapToken } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const TIME_TRAP_SECRET = 'single-use-suite-time-trap-secret-0123456789'
const ADD_PATH = '/api/v1/public/single_use_forms/add'

const formSeed = defineSeed({
  slug: 'single_use_forms',
  label: 'Single Use Form',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } }],
})

describe('public slice — single-use Time-Trap token (real D1)', () => {
  let harness: TestHarness
  let visitor: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [formSeed],
      env: { PUBLIC_TIME_TRAP_SECRET: TIME_TRAP_SECRET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM public_time_trap_tokens').run()
    visitor = harness.anonymous()
  })

  it('refuses a consumed token whose signature is written differently and stores nothing more', async () => {
    const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 2)
    const first = await visitor.post(ADD_PATH, { data: { title: 'First' }, _timeTrapToken: token })
    expect(first.status).toBe(201) // precondition
    const [payload, signature] = token.split('.')

    const response = await visitor.post(ADD_PATH, { data: { title: 'Second' }, _timeTrapToken: `${payload}.${signature.toUpperCase()}` })

    expect(response.status).toBe(422)
    const body = await response.json<{ type: string }>()
    expect(body.type).toContain('time-trap-violation')
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_single_use_forms').first<{ n: number }>()
    expect(row?.n).toBe(1)
  })
})
