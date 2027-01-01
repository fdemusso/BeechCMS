// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Auth slice — integration tier. Covers what happens the moment a sign-in attempt window fills up (password and
 * second factor): one security alert and one email to the owner per window, and nothing for an unknown address.
 * The windows themselves are covered in password-attempts and mfa-login.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import {
  CANONICAL_USERS,
  CollectingExecutionContext,
  createTestHarness,
  seedActiveMfaEnrolment,
  type TestClient,
  type TestHarness,
} from '@beechcms/testing'
import { MFA_VERIFY_ATTEMPT_LIMIT, PASSWORD_ATTEMPT_LIMIT, sha256hex } from '@beechcms/core'
import { createBeechApp } from '../../../factory'
import { buildDefaultRegistry, type IRateLimiterRegistry } from '../../../middleware/rate-limit.middleware'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const target = CANONICAL_USERS.editor
const WRONG_PASSWORD = 'wrong-password-1'
const WRONG_CODE = '000000'

// Every request meets the limiters of a cold isolate, so only the durable windows can hold.
const coldIsolateLimiters: IRateLimiterRegistry = {
  getLimiter: (name) => buildDefaultRegistry().getLimiter(name),
}

describe('auth slice — lockout emails (real D1)', () => {
  // Resend is the one outside service: its endpoint is stubbed, the provider code is not.
  const resend = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'))
  let harness: TestHarness
  let executionCtx: CollectingExecutionContext
  let visitor: TestClient

  beforeEach(async () => {
    resend.mockClear()
    vi.stubGlobal('fetch', resend)
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { EMAIL_API_KEY: 'email-key' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, rateLimiterRegistry: coldIsolateLimiters }),
    })
    await harness.db.batch([
      harness.db.prepare('DELETE FROM password_attempts'),
      harness.db.prepare('DELETE FROM activity_logs'),
      harness.db.prepare('DELETE FROM user_mfa'),
      harness.db.prepare("UPDATE users SET is_active = 1, language = 'es'"),
    ])
    executionCtx = new CollectingExecutionContext()
    visitor = harness.anonymous().withExecutionContext(executionCtx)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** The window ten wrong passwords would leave, written directly so the test pays for no bcrypt check. */
  async function fillPasswordWindow(email: string): Promise<void> {
    await harness.db
      .prepare('INSERT INTO password_attempts (account_key, attempt_count, window_started_at) VALUES (?, ?, ?)')
      .bind(await sha256hex(email), PASSWORD_ATTEMPT_LIMIT.maxAttempts, harness.clock.nowSeconds())
      .run()
  }

  function sentEmails(): Array<{ to: string[]; subject: string }> {
    return resend.mock.calls.map(([, init]) => {
      const { to, subject } = JSON.parse(String(init.body)) as { to: string[]; subject: string }
      return { to, subject }
    })
  }

  async function alertReasons(): Promise<unknown[]> {
    const { results } = await harness.db
      .prepare("SELECT details FROM activity_logs WHERE action = 'security_alert'")
      .all<{ details: string }>()
    return results.map((row) => (JSON.parse(row.details) as { reason: unknown }).reason)
  }

  it('the attempt that finds the password window full alerts the owner, and the next ones do not', async () => {
    await fillPasswordWindow(target.email)

    const first = await visitor.post('/auth/login', { email: target.email, password: WRONG_PASSWORD })
    const second = await visitor.post('/auth/login', { email: target.email, password: WRONG_PASSWORD })
    await executionCtx.settle()

    expect([first.status, second.status]).toEqual([429, 429])
    expect(sentEmails()).toEqual([{ to: [target.email], subject: 'Demasiadas contraseñas incorrectas en tu cuenta de Beech CMS' }])
    expect(await alertReasons()).toEqual(['password-locked'])
  })

  it('an unknown address gets the same 429 and leaves neither an alert nor an email', async () => {
    const unknownEmail = 'nobody-here@example.com'
    await fillPasswordWindow(unknownEmail)
    await fillPasswordWindow(target.email)

    const known = await visitor.post('/auth/login', { email: target.email, password: WRONG_PASSWORD })
    await executionCtx.settle()
    resend.mockClear()
    await harness.db.prepare('DELETE FROM activity_logs').run()
    const unknown = await visitor.post('/auth/login', { email: unknownEmail, password: WRONG_PASSWORD })
    await executionCtx.settle()

    expect(unknown.status).toBe(known.status)
    expect(await unknown.text()).toBe(await known.text())
    expect(unknown.headers.get('Retry-After')).toBe(known.headers.get('Retry-After'))
    expect(sentEmails()).toEqual([])
    expect(await alertReasons()).toEqual([])
  })

  it('a deactivated account is recorded but not emailed', async () => {
    await harness.db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').bind(target.id).run()
    await fillPasswordWindow(target.email)

    const response = await visitor.post('/auth/login', { email: target.email, password: WRONG_PASSWORD })
    await executionCtx.settle()

    expect(response.status).toBe(429)
    expect(sentEmails()).toEqual([])
    expect(await alertReasons()).toEqual(['password-locked'])
  })

  it('the code that finds the second-factor window full alerts the owner, and the next one does not', async () => {
    await seedActiveMfaEnrolment(harness.db, target.id)
    const login = await visitor.post('/auth/login', { email: target.email, password: target.password })
    const { challenge } = await login.json<{ challenge: string }>()
    await harness.db
      .prepare('UPDATE user_mfa SET attempt_count = ?, attempt_window_started_at = ? WHERE user_id = ?')
      .bind(MFA_VERIFY_ATTEMPT_LIMIT.maxAttempts, harness.clock.nowSeconds(), target.id)
      .run()

    const first = await visitor.post('/auth/mfa/verify', { challenge, code: WRONG_CODE })
    const second = await visitor.post('/auth/mfa/verify', { challenge, code: WRONG_CODE })
    await executionCtx.settle()

    expect([first.status, second.status]).toEqual([429, 429])
    expect(sentEmails()).toEqual([{ to: [target.email], subject: 'Demasiados códigos de dos factores incorrectos en tu cuenta de Beech CMS' }])
    expect(await alertReasons()).toEqual(['code-locked'])
  })
})
