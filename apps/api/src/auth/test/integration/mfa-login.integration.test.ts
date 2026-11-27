// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Auth slice — integration tier. Covers the two-phase login (POST /auth/login, then POST /auth/mfa/verify)
 * against real D1 through the full middleware chain. The dashboard code step is not covered here.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import {
  CANONICAL_USERS,
  createTestHarness,
  seedActiveMfaEnrolment,
  testTotpCode,
  type HarnessAuthProviders,
  type TestHarness,
} from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const mfaUser = CANONICAL_USERS.admin
const plainUser = CANONICAL_USERS.editor
const CHALLENGE_TTL_MS = 300_000
const WRONG_CODE = '000000'

interface LoginSession {
  token: string
  expiresIn: string
}

interface LoginChallenge {
  mfaRequired: true
  challenge: string
  expiresIn: string
}

describe('auth slice — two-phase login (real D1)', () => {
  let harness: TestHarness
  let authProviders: HarnessAuthProviders

  async function buildHarness(extraEnv: Record<string, unknown> = {}): Promise<TestHarness> {
    __resetSeedRegistryCache()
    return createTestHarness({
      db: env.DB,
      env: extraEnv,
      createApp: (providers) => {
        authProviders = providers
        return createBeechApp({ seeds: [], authProviders: providers })
      },
    })
  }

  beforeEach(async () => {
    harness = await buildHarness()
    await harness.db.batch([
      harness.db.prepare('DELETE FROM user_mfa'),
      harness.db.prepare('DELETE FROM refresh_tokens'),
      harness.db.prepare('DELETE FROM activity_logs'),
      // seedUsers is INSERT OR IGNORE, so an account deactivated by an earlier test stays inactive.
      harness.db.prepare('UPDATE users SET is_active = 1'),
    ])
  })

  function login(email: string, password: string, client = harness): Promise<Response> {
    return client.anonymous().post('/auth/login', { email, password })
  }

  function verify(challenge: string, code: string, client = harness): Promise<Response> {
    return client.anonymous().post('/auth/mfa/verify', { challenge, code })
  }

  /** Seeds an active enrolment for the admin and completes the password step. */
  async function startMfaLogin(client = harness): Promise<string> {
    await seedActiveMfaEnrolment(client.db, mfaUser.id)
    const response = await login(mfaUser.email, mfaUser.password, client)
    return (await response.json<LoginChallenge>()).challenge
  }

  function currentCode(stepOffset = 0): Promise<string> {
    return testTotpCode(harness.clock.nowSeconds(), stepOffset)
  }

  async function refreshRowCount(userId: string): Promise<number> {
    const row = await harness.db
      .prepare('SELECT COUNT(*) AS n FROM refresh_tokens WHERE user_id = ?')
      .bind(userId)
      .first<{ n: number }>()
    return row!.n
  }

  async function activityDetails(userId: string, action: string): Promise<Array<Record<string, unknown>>> {
    const { results } = await harness.db
      .prepare('SELECT details FROM activity_logs WHERE entity_id = ? AND action = ?')
      .bind(userId, action)
      .all<{ details: string | null }>()
    return results.map((row) => JSON.parse(row.details ?? '{}') as Record<string, unknown>)
  }

  async function lastUsedStep(userId: string): Promise<number | null> {
    const row = await harness.db
      .prepare('SELECT last_used_step FROM user_mfa WHERE user_id = ?')
      .bind(userId)
      .first<{ last_used_step: number | null }>()
    return row!.last_used_step
  }

  describe('POST /auth/login', () => {
    it('a user without MFA receives a session, a refresh cookie and one refresh row', async () => {
      const response = await login(plainUser.email, plainUser.password)

      expect(response.status).toBe(200)
      expect(response.headers.get('Set-Cookie')).toContain('refresh_token=')
      const body = await response.json<LoginSession>()
      expect(body.token).toBeTruthy()
      expect(await refreshRowCount(plainUser.id)).toBe(1)
    })

    it('an active MFA enrolment answers only the challenge: no cookie, no refresh row, no login entry', async () => {
      await seedActiveMfaEnrolment(harness.db, mfaUser.id)

      const response = await login(mfaUser.email, mfaUser.password)

      expect(response.status).toBe(200)
      const body = await response.json<LoginChallenge>()
      expect(body).toMatchObject({ mfaRequired: true, expiresIn: '5m' })
      expect(body.challenge.length).toBeGreaterThan(0)
      expect(response.headers.get('Set-Cookie')).toBeNull()
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
      expect(await activityDetails(mfaUser.id, 'login')).toEqual([])
    })

    it('a wrong password for an account with MFA answers the same 401 body as for one without', async () => {
      await seedActiveMfaEnrolment(harness.db, mfaUser.id)
      const withoutMfa = await login(plainUser.email, 'wrong-password-1')
      const withoutMfaBody = await withoutMfa.json<{ error: string }>()

      const response = await login(mfaUser.email, 'wrong-password-1')

      expect(response.status).toBe(401)
      expect(await response.json<{ error: string }>()).toEqual(withoutMfaBody)
      expect(withoutMfa.status).toBe(401)
    })
  })

  describe('POST /auth/mfa/verify', () => {
    it('a valid challenge and the current code open a session and record the step', async () => {
      const challenge = await startMfaLogin()

      const response = await verify(challenge, await currentCode())

      expect(response.status).toBe(200)
      const body = await response.json<LoginSession>()
      expect(body.token).toBeTruthy()
      expect(response.headers.get('Set-Cookie')).toContain('refresh_token=')
      expect(await refreshRowCount(mfaUser.id)).toBe(1)
      expect(await activityDetails(mfaUser.id, 'login')).toMatchObject([{ mfa: true }])
      expect(await lastUsedStep(mfaUser.id)).not.toBeNull()
    })

    it('the same code submitted twice with the same challenge is refused the second time', async () => {
      const challenge = await startMfaLogin()
      const code = await currentCode()
      await verify(challenge, code)

      // Regression guard: without the step replay guard a shoulder-surfed code opens unlimited sessions.
      const replay = await verify(challenge, code)

      expect(replay.status).toBe(401)
      expect(await refreshRowCount(mfaUser.id)).toBe(1)
    })

    it('a code one step behind the clock is accepted', async () => {
      const challenge = await startMfaLogin()

      const response = await verify(challenge, await currentCode(-1))

      expect(response.status).toBe(200)
      expect(await refreshRowCount(mfaUser.id)).toBe(1)
    })

    it('a code two steps behind the clock is refused', async () => {
      const challenge = await startMfaLogin()

      const response = await verify(challenge, await currentCode(-2))

      expect(response.status).toBe(401)
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
    })

    it('a wrong code is refused, logged as wrong-code and opens no session', async () => {
      const challenge = await startMfaLogin()

      const response = await verify(challenge, WRONG_CODE)

      expect(response.status).toBe(401)
      expect(await response.json<{ error: string }>()).toEqual({ error: 'Invalid credentials' })
      expect(await activityDetails(mfaUser.id, 'login_failed')).toMatchObject([{ reason: 'wrong-code' }])
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
    })

    it('an expired challenge is refused and its code is not consumed', async () => {
      const challenge = await startMfaLogin()
      const code = await currentCode()
      harness.clock.advance(CHALLENGE_TTL_MS)

      const response = await verify(challenge, code)

      expect(response.status).toBe(401)
      expect(await lastUsedStep(mfaUser.id)).toBeNull()
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
    })

    it.each([
      ['a tampered challenge', 401, (challenge: string, code: string) => ({ challenge: `${challenge}x`, code })],
      ['a 5-digit code', 400, (challenge: string) => ({ challenge, code: '12345' })],
    ])('%s is refused with its status and opens no session', async (_label, expectedStatus, buildBody) => {
      const challenge = await startMfaLogin()
      const body = buildBody(challenge, await currentCode())

      const response = await harness.anonymous().post('/auth/mfa/verify', body)

      expect(response.status).toBe(expectedStatus)
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
    })

    it('a challenge of a user deactivated after the password step is refused', async () => {
      const challenge = await startMfaLogin()
      await harness.db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').bind(mfaUser.id).run()

      const response = await verify(challenge, await currentCode())

      expect(response.status).toBe(401)
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
    })

    it('the sixth wrong code is rate limited with a Retry-After header', async () => {
      const challenge = await startMfaLogin()
      for (let attempt = 0; attempt < 5; attempt++) await verify(challenge, WRONG_CODE)

      const response = await verify(challenge, WRONG_CODE)

      expect(response.status).toBe(429)
      expect(response.headers.get('Retry-After')).toMatch(/^\d+$/)
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
    })

    it('a fresh app instance still refuses the correct code after five wrong ones', async () => {
      const challenge = await startMfaLogin()
      for (let attempt = 0; attempt < 5; attempt++) await verify(challenge, WRONG_CODE)
      const code = await currentCode()
      // A second app has empty in-memory limiters and stands in for another isolate.
      const freshApp = createBeechApp({ seeds: [], authProviders })

      // This is the cross-isolate bound of user_mfa.attempt_count: the correct code must not bypass it.
      const response = await freshApp.request(
        '/auth/mfa/verify',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge, code }) },
        harness.env,
      )

      expect(response.status).toBe(429)
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
      expect(await lastUsedStep(mfaUser.id)).toBeNull()
    })

    it('a missing encryption key answers 503 mfa_unavailable and opens no session', async () => {
      const unconfigured = await buildHarness({ MFA_ENCRYPTION_KEY: '' })
      const challenge = await startMfaLogin(unconfigured)

      const response = await verify(challenge, await currentCode(), unconfigured)

      expect(response.status).toBe(503)
      expect(await response.json<{ code: string }>()).toMatchObject({ code: 'mfa_unavailable' })
      expect(await refreshRowCount(mfaUser.id)).toBe(0)
    })
  })

  describe('POST /auth/login with a missing encryption key', () => {
    it('a user without MFA still signs in', async () => {
      const unconfigured = await buildHarness({ MFA_ENCRYPTION_KEY: '' })

      const response = await login(plainUser.email, plainUser.password, unconfigured)

      expect(response.status).toBe(200)
      expect(await refreshRowCount(plainUser.id)).toBe(1)
    })
  })
})
