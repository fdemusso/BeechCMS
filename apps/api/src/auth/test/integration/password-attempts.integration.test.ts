// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Auth slice — integration tier. Covers the durable per-account password attempt window on POST /auth/login
 * against real D1. Every request runs with the limiters of a cold isolate, so only the D1 window can hold.
 * The re-auth and password-reset sides of the same window are covered in the settings and password-reset slices.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestHarness } from '@beechcms/testing'
import { PASSWORD_ATTEMPT_LIMIT, sha256hex } from '@beechcms/core'
import { createBeechApp } from '../../../factory'
import { AUTH_ERRORS } from '../../constants'
import { buildDefaultRegistry, type IRateLimiterRegistry } from '../../../middleware/rate-limit.middleware'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const target = CANONICAL_USERS.editor
const WRONG_PASSWORD = 'wrong-password-1'
const UNKNOWN_EMAIL = 'nobody-here@example.com'
// Every attempt runs a real bcrypt check; ten or more in one test overrun the default 5 s under a loaded coverage run.
const SEQUENTIAL_BCRYPT_TIMEOUT_MS = 30_000

// A production attacker spreads requests over many isolates, each with full in-memory buckets.
// Rebuilding the registry on every lookup gives each request the limiters of a brand-new isolate.
const coldIsolateLimiters: IRateLimiterRegistry = {
  getLimiter: (name) => buildDefaultRegistry().getLimiter(name),
}

describe('auth slice — durable password attempt window (real D1)', () => {
  let harness: TestHarness

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, rateLimiterRegistry: coldIsolateLimiters }),
    })
    await harness.db.batch([
      harness.db.prepare('DELETE FROM password_attempts'),
      harness.db.prepare('DELETE FROM refresh_tokens'),
      harness.db.prepare('UPDATE users SET is_active = 1'),
    ])
  })

  function login(email: string, password: string): Promise<Response> {
    return harness.anonymous().post('/auth/login', { email, password })
  }

  async function failLogins(email: string, count: number): Promise<void> {
    for (let attempt = 0; attempt < count; attempt++) await login(email, WRONG_PASSWORD)
  }

  /** The window ten wrong passwords would leave, written directly so the test pays for one bcrypt check only. */
  async function seedWindow(email: string, attemptCount: number): Promise<void> {
    await harness.db
      .prepare('INSERT INTO password_attempts (account_key, attempt_count, window_started_at) VALUES (?, ?, ?)')
      .bind(await sha256hex(email), attemptCount, harness.clock.nowSeconds())
      .run()
  }

  async function attemptRowCount(): Promise<number> {
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM password_attempts').first<{ n: number }>()
    return row!.n
  }

  async function refreshRowCount(userId: string): Promise<number> {
    const row = await harness.db
      .prepare('SELECT COUNT(*) AS n FROM refresh_tokens WHERE user_id = ?')
      .bind(userId)
      .first<{ n: number }>()
    return row!.n
  }

  describe('POST /auth/login', () => {
    it('once the window is full even the right password is refused with 429, whatever isolate answers', async () => {
      await failLogins(target.email, PASSWORD_ATTEMPT_LIMIT.maxAttempts)

      // Regression guard: the per-account bucket lived only in isolate memory, so a fresh isolate granted a new budget.
      const response = await login(target.email, target.password)

      expect(response.status).toBe(429)
      expect(await response.json<{ error: string }>()).toEqual({ error: AUTH_ERRORS.RATE_LIMIT_EXCEEDED })
      expect(response.headers.get('Retry-After')).toBe(String(PASSWORD_ATTEMPT_LIMIT.windowSeconds))
      expect(await refreshRowCount(target.id)).toBe(0)
    }, SEQUENTIAL_BCRYPT_TIMEOUT_MS)

    it('an unknown address hits the same 429 after the same number of attempts', async () => {
      await failLogins(UNKNOWN_EMAIL, PASSWORD_ATTEMPT_LIMIT.maxAttempts)

      // Refusing only real accounts would let the 429 reveal which addresses exist.
      const response = await login(UNKNOWN_EMAIL, WRONG_PASSWORD)

      expect(response.status).toBe(429)
      expect(response.headers.get('Retry-After')).toBe(String(PASSWORD_ATTEMPT_LIMIT.windowSeconds))
    }, SEQUENTIAL_BCRYPT_TIMEOUT_MS)

    it('the address is counted case-insensitively, so changing its case buys no attempts', async () => {
      await failLogins(target.email.toUpperCase(), 1)
      await harness.db.prepare('UPDATE password_attempts SET attempt_count = ?').bind(PASSWORD_ATTEMPT_LIMIT.maxAttempts).run()

      const response = await login(target.email, target.password)

      expect(response.status).toBe(429)
      expect(await attemptRowCount()).toBe(1)
    })

    it('the stored key is a hash, never the typed address', async () => {
      await failLogins(UNKNOWN_EMAIL, 1)

      const row = await harness.db.prepare('SELECT account_key FROM password_attempts').first<{ account_key: string }>()

      expect(row?.account_key).toMatch(/^[0-9a-f]{64}$/)
      expect(row?.account_key).not.toContain('example.com')
    })

    it('a right password inside the window opens the session and clears the window', async () => {
      await seedWindow(target.email, PASSWORD_ATTEMPT_LIMIT.maxAttempts - 1)

      const response = await login(target.email, target.password)

      expect(response.status).toBe(200)
      expect(await refreshRowCount(target.id)).toBe(1)
      expect(await attemptRowCount()).toBe(0)
    })

    it('a full window reopens once its fifteen minutes have passed', async () => {
      await seedWindow(target.email, PASSWORD_ATTEMPT_LIMIT.maxAttempts)
      harness.clock.advance(PASSWORD_ATTEMPT_LIMIT.windowSeconds * 1000)

      const response = await login(target.email, target.password)

      expect(response.status).toBe(200)
      expect(await refreshRowCount(target.id)).toBe(1)
    })

    it('the Retry-After of a full window counts down from when the window opened', async () => {
      await seedWindow(target.email, PASSWORD_ATTEMPT_LIMIT.maxAttempts)
      harness.clock.advance(600_000)

      const response = await login(target.email, target.password)

      expect(response.status).toBe(429)
      expect(response.headers.get('Retry-After')).toBe(String(PASSWORD_ATTEMPT_LIMIT.windowSeconds - 600))
    })

    it('parallel wrong passwords beyond the limit let exactly the limit through to the password check', async () => {
      const burst = PASSWORD_ATTEMPT_LIMIT.maxAttempts + 5

      const responses = await Promise.all(Array.from({ length: burst }, () => login(target.email, WRONG_PASSWORD)))

      const statuses = responses.map((response) => response.status)
      expect(statuses.filter((status) => status === 401)).toHaveLength(PASSWORD_ATTEMPT_LIMIT.maxAttempts)
      expect(statuses.filter((status) => status === 429)).toHaveLength(5)
      const row = await harness.db.prepare('SELECT attempt_count FROM password_attempts').first<{ attempt_count: number }>()
      expect(row!.attempt_count).toBe(PASSWORD_ATTEMPT_LIMIT.maxAttempts + 1)
    }, SEQUENTIAL_BCRYPT_TIMEOUT_MS)
  })
})
