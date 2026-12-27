// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Auth slice — integration tier. The ids and timestamps a sign-in persists come from the app's injected
 * `IIdGenerator` and `IClock` (#561), not from a second system instance.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, RecordingIdGenerator, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const user = CANONICAL_USERS.editor
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60

// Arbitrary re-auth window: rotation must copy it, whatever it is.
const CONFIRMED_UNTIL = 1234

interface SessionRow {
  id: string
  confirmed_until: number | null
  expires_at: number
  revoked_at: number | null
}

describe('auth slice — session ids (real D1)', () => {
  let harness: TestHarness
  let idGenerator: RecordingIdGenerator

  beforeEach(async () => {
    __resetSeedRegistryCache()
    idGenerator = new RecordingIdGenerator()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, idGenerator }),
    })
    await harness.db.batch([
      harness.db.prepare('DELETE FROM refresh_tokens'),
      harness.db.prepare('DELETE FROM activity_logs'),
      harness.db.prepare('DELETE FROM password_attempts'),
    ])
  })

  function login(): Promise<Response> {
    return harness.anonymous().post('/auth/login', { email: user.email, password: user.password })
  }

  async function sessions(): Promise<SessionRow[]> {
    const { results } = await harness.db.prepare('SELECT id, expires_at, revoked_at, confirmed_until FROM refresh_tokens').all<SessionRow>()
    return results
  }

  async function sessionIdOf(response: Response): Promise<string | undefined> {
    const { token } = await response.json<{ token: string }>()
    return (await harness.tokenService.verify(token))?.sid
  }

  describe('POST /auth/login', () => {
    it('the refresh row, the token sid and the activity entry carry ids of the injected generator', async () => {
      const response = await login()

      expect(response.status).toBe(200)
      const rows = await sessions()
      expect(rows).toHaveLength(1)
      expect(idGenerator.minted).toContain(rows[0]!.id)
      expect(rows[0]!.expires_at).toBe(harness.clock.nowSeconds() + REFRESH_TTL_SECONDS)
      expect(await sessionIdOf(response)).toBe(rows[0]!.id)
      const activity = await harness.db.prepare("SELECT id FROM activity_logs WHERE action = 'login'").first<{ id: string }>()
      expect(idGenerator.minted).toContain(activity?.id)
    })
  })

  describe('POST /auth/refresh', () => {
    it('rotates to a row minted by the injected generator and revokes the old one at the injected time', async () => {
      const signedIn = await login()
      const cookie = signedIn.headers.get('Set-Cookie')!.split(';')[0]!
      const previousId = (await sessions())[0]!.id
      await harness.db.prepare('UPDATE refresh_tokens SET confirmed_until = ?').bind(CONFIRMED_UNTIL).run()
      harness.clock.advance(60_000)

      const response = await harness.anonymous().request('/auth/refresh', { method: 'POST', headers: { Cookie: cookie } })

      expect(response.status).toBe(200)
      const rows = await sessions()
      const previous = rows.find((row) => row.id === previousId)
      const next = rows.find((row) => row.id !== previousId)
      expect(previous?.revoked_at).toBe(harness.clock.nowSeconds())
      expect(idGenerator.minted).toContain(next?.id)
      expect(next?.expires_at).toBe(harness.clock.nowSeconds() + REFRESH_TTL_SECONDS)
      expect(await sessionIdOf(response)).toBe(next?.id)
      expect(next?.confirmed_until).toBe(CONFIRMED_UNTIL)
    })
  })
})
