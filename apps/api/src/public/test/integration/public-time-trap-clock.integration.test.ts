// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — Time-Trap clock integration tier. The token is stamped, judged and recorded on the app's
 * injected `IClock`; the harness clock is frozen months away from wall time, so a system-time read shows up.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const publicFormSeed = defineSeed({
  slug: 'public_form',
  label: 'Public Form',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } },
  ],
})

const SECRET = 'operator-configured-time-trap-secret-0123456789'
const TOKEN_LIFETIME_SECONDS = 3600

describe('public slice — Time-Trap clock (real D1)', () => {
  let harness: TestHarness
  let anonymous: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [publicFormSeed],
      env: { PUBLIC_TIME_TRAP_SECRET: SECRET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM public_time_trap_tokens').run()
    anonymous = harness.anonymous()
  })

  async function issueToken(): Promise<string> {
    const response = await anonymous.get('/api/v1/public/timetrap/token')
    return (await response.json<{ token: string }>()).token
  }

  function submit(token: string): Promise<Response> {
    return anonymous.post('/api/v1/public/public_form/add', { data: { title: 'Hello' }, _timeTrapToken: token })
  }

  async function entryCount(): Promise<number> {
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_public_form').first<{ n: number }>()
    return row!.n
  }

  describe('GET /api/v1/public/timetrap/token', () => {
    it('stamps the token with the injected time', async () => {
      const response = await anonymous.get('/api/v1/public/timetrap/token')

      expect(response.status).toBe(200)
      const { token } = await response.json<{ token: string }>()
      expect(token.startsWith(`t0_${harness.clock.nowSeconds()}.`)).toBe(true)
    })
  })

  describe('POST /api/v1/public/:seed/add', () => {
    it('accepts a token once enough injected time has passed and records its use on the same clock', async () => {
      const issuedAt = harness.clock.nowSeconds()
      const token = await issueToken()
      harness.clock.advance(2000)

      const response = await submit(token)

      expect(response.status).toBe(201)
      expect(await entryCount()).toBe(1)
      const used = await harness.db
        .prepare('SELECT used_at, expires_at FROM public_time_trap_tokens')
        .first<{ used_at: number; expires_at: number }>()
      expect(used).toEqual({ used_at: issuedAt + 2, expires_at: issuedAt + TOKEN_LIFETIME_SECONDS })
    })

    it('refuses a token submitted before the injected clock has moved and stores nothing', async () => {
      const token = await issueToken()

      const response = await submit(token)

      expect(response.status).toBe(422)
      expect((await response.json<{ type: string }>()).type).toContain('time-trap-violation')
      expect(await entryCount()).toBe(0)
    })

    it('refuses a token older than an hour of injected time and stores nothing', async () => {
      const token = await issueToken()
      harness.clock.advance((TOKEN_LIFETIME_SECONDS + 1) * 1000)

      const response = await submit(token)

      expect(response.status).toBe(422)
      expect((await response.json<{ type: string }>()).type).toContain('time-trap-violation')
      expect(await entryCount()).toBe(0)
    })
  })
})
