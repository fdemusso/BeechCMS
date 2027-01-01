// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Password-reset slice — integration tier. POST /auth/reset-password must consume a one-time token
 * atomically (#589) and land the token burn, the password rewrite and the session revoke as one
 * unit (#590). The repository unit test only asserts the statements are issued, so it cannot see
 * that two requests holding the same token both pass the validity read and both write, nor that a
 * failure mid-way leaves a burned token with the old password.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import bcrypt from 'bcryptjs'
import { env } from 'cloudflare:test'
import { PASSWORD_ATTEMPT_LIMIT, sha256hex } from '@beechcms/core'
import { CANONICAL_USERS, CollectingExecutionContext, createTestHarness, seedActiveMfaEnrolment, testTotpCode, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const RESET_TOKEN = 'reset-token-plaintext-0123456789'
const TOKEN_ID = 'prt-race-1'

describe('password-reset slice — integration (real D1)', () => {
  let harness: TestHarness
  const user = CANONICAL_USERS.editor

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      // The mail provider is pointed at a closed local port: the send runs inside waitUntil and
      // its failure is swallowed by the handler, so no suite ever reaches a real mail service.
      env: { EMAIL_PROVIDER: 'smtp', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    // seedUsers is INSERT OR IGNORE, so an account deactivated by an earlier test stays inactive.
    await harness.db.prepare('UPDATE users SET is_active = 1 WHERE id = ?').bind(user.id).run()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // createBeechApp binds the handlers' `clock` to SystemClock; only the token service honours the
  // harness clock. A frozen-clock expiry would therefore make every seeded token look expired.
  async function issueResetToken(): Promise<void> {
    await harness.db.prepare('DELETE FROM password_reset_tokens').run()
    await harness.db
      .prepare('INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
      .bind(TOKEN_ID, user.id, await sha256hex(RESET_TOKEN), Math.floor(Date.now() / 1000) + 1800)
      .run()
  }

  // The handler reads `executionCtx` eagerly and Hono throws when the client carries none.
  // Settling keeps the activity-log writes of one request out of the assertions on the next.
  async function postResetPassword(rawBody: string): Promise<Response> {
    const executionCtx = new CollectingExecutionContext()
    const response = await harness
      .anonymous()
      .withExecutionContext(executionCtx)
      .request('/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: rawBody })
    await executionCtx.settle()
    return response
  }

  async function reset(password: string): Promise<Response> {
    return postResetPassword(JSON.stringify({ token: RESET_TOKEN, password }))
  }

  async function storedPasswordHash(): Promise<string> {
    const row = await harness.db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string }>()
    return row!.password_hash
  }

  async function seedSessions(): Promise<void> {
    await harness.db.prepare('DELETE FROM refresh_tokens').run()
    const expiresAt = Math.floor(Date.now() / 1000) + 3600
    await harness.db.batch(
      ['rt-1', 'rt-2'].map((id) =>
        harness.db
          .prepare('INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
          .bind(id, user.id, `hash-${id}`, expiresAt),
      ),
    )
  }

  async function revokedSessionCount(): Promise<number> {
    const row = await harness.db
      .prepare('SELECT COUNT(*) AS n FROM refresh_tokens WHERE user_id = ? AND revoked_at IS NOT NULL')
      .bind(user.id)
      .first<{ n: number }>()
    return row!.n
  }

  async function usedTokenCount(): Promise<number> {
    const row = await harness.db
      .prepare('SELECT COUNT(*) AS n FROM password_reset_tokens WHERE id = ? AND used_at IS NOT NULL')
      .bind(TOKEN_ID)
      .first<{ n: number }>()
    return row!.n
  }

  describe('POST /auth/reset-password', () => {
    it('accepts a valid token once and persists the new password', async () => {
      await issueResetToken()

      const response = await reset('first-new-password')

      expect(response.status).toBe(200)
      expect(bcrypt.compareSync('first-new-password', await storedPasswordHash())).toBe(true)
      expect(await usedTokenCount()).toBe(1)
    })

    it('revokes every session of the user when the password is reset', async () => {
      await issueResetToken()
      await seedSessions()

      const response = await reset('first-new-password')

      expect(response.status).toBe(200)
      expect(await revokedSessionCount()).toBe(2)
    })

    it('emails the owner once, in their stored language, without the reset token', async () => {
      const mailServer = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'))
      vi.stubGlobal('fetch', mailServer)
      await issueResetToken()
      await harness.db.prepare("UPDATE users SET language = 'fr' WHERE id = ?").bind(user.id).run()

      const response = await reset('first-new-password')

      expect(response.status).toBe(200)
      expect(mailServer).toHaveBeenCalledTimes(1)
      const message = String(mailServer.mock.calls[0][1].body)
      expect(message).toContain(user.email)
      expect(message).toContain('mot de passe')
      expect(message).not.toContain(RESET_TOKEN)
    })

    it('clears a full password attempt window, so the owner can sign in at once', async () => {
      await issueResetToken()
      await harness.db.prepare('DELETE FROM password_attempts').run()
      await harness.db
        .prepare('INSERT INTO password_attempts (account_key, attempt_count, window_started_at) VALUES (?, ?, ?)')
        .bind(await sha256hex(user.email), PASSWORD_ATTEMPT_LIMIT.maxAttempts + 1, harness.clock.nowSeconds())
        .run()

      // The reset link is the way out of a window someone else filled with wrong passwords.
      const response = await reset('first-new-password')

      expect(response.status).toBe(200)
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM password_attempts').first<{ n: number }>()
      expect(row!.n).toBe(0)
    })

    it('drops a pending email change, whose link then stops working', async () => {
      await issueResetToken()
      await harness.db
        .prepare('INSERT OR REPLACE INTO email_change_requests (user_id, new_email, token_hash, expires_at) VALUES (?, ?, ?, ?)')
        .bind(user.id, 'new-address@beech.test', 'hash-email-change', Math.floor(Date.now() / 1000) + 3600)
        .run()

      const response = await reset('first-new-password')

      expect(response.status).toBe(200)
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM email_change_requests').first<{ n: number }>()
      expect(row!.n).toBe(0)
    })

    it('persists nothing when the session revoke fails mid-way', async () => {
      await issueResetToken()
      await seedSessions()
      const hashBefore = await storedPasswordHash()
      await harness.db.exec(
        `CREATE TRIGGER fail_session_revoke BEFORE UPDATE ON refresh_tokens BEGIN SELECT RAISE(ABORT, 'injected revoke failure'); END`,
      )

      try {
        const response = await reset('first-new-password')

        expect(response.status).toBeGreaterThanOrEqual(500)
        expect(await storedPasswordHash()).toBe(hashBefore)
        expect(await usedTokenCount()).toBe(0)
        expect(await revokedSessionCount()).toBe(0)
      } finally {
        await harness.db.exec('DROP TRIGGER fail_session_revoke')
      }
    })

    it('rejects a sequential replay of a consumed token and keeps the first password', async () => {
      await issueResetToken()
      const first = await reset('first-new-password')
      expect(first.status).toBe(200)

      const replay = await reset('attacker-password-1')

      expect(replay.status).toBe(400)
      expect(bcrypt.compareSync('first-new-password', await storedPasswordHash())).toBe(true)
    })

    it.each([
      ['null', 'null'],
      ['an array', '[]'],
      ['a string', '"token"'],
      ['a number', '42'],
    ])('rejects a JSON body that is %s with 400 instead of crashing', async (_label, rawBody) => {
      await issueResetToken()
      const hashBefore = await storedPasswordHash()

      const response = await postResetPassword(rawBody)

      expect(response.status).toBe(400)
      expect(await storedPasswordHash()).toBe(hashBefore)
      expect(await usedTokenCount()).toBe(0)
    })

    it('rejects a valid token that belongs to a deactivated account and keeps its password', async () => {
      await issueResetToken()
      await harness.db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').bind(user.id).run()
      const hashBefore = await storedPasswordHash()

      const response = await reset('first-new-password')

      expect(response.status).toBe(400)
      expect(await storedPasswordHash()).toBe(hashBefore)
      expect(await usedTokenCount()).toBe(0)
    })

    it('lets only one of two concurrent requests redeem the same token', async () => {
      await issueResetToken()

      // Both requests pass the validity read before either consumes the token: the bcrypt hash
      // sits between check and write, so Promise.all reliably interleaves them.
      const [responseA, responseB] = await Promise.all([reset('password-from-a'), reset('password-from-b')])

      expect([responseA.status, responseB.status].sort()).toEqual([200, 400])
      const winnerPassword = responseA.status === 200 ? 'password-from-a' : 'password-from-b'
      const loserPassword = responseA.status === 200 ? 'password-from-b' : 'password-from-a'
      const stored = await storedPasswordHash()
      expect(bcrypt.compareSync(winnerPassword, stored)).toBe(true)
      expect(bcrypt.compareSync(loserPassword, stored)).toBe(false)
    })
  })

  describe('with an active second factor', () => {
    beforeEach(async () => {
      await harness.db.prepare('DELETE FROM user_mfa').run()
      await harness.db.prepare('DELETE FROM activity_logs WHERE entity_id = ?').bind(user.id).run()
      await seedActiveMfaEnrolment(harness.db, user.id)
    })

    function resetWithCode(password: string, mfaCode?: string): Promise<Response> {
      return postResetPassword(JSON.stringify({ token: RESET_TOKEN, password, ...(mfaCode === undefined ? {} : { mfaCode }) }))
    }

    async function activityRows(action: string): Promise<Array<Record<string, unknown>>> {
      const { results } = await harness.db
        .prepare('SELECT details FROM activity_logs WHERE entity_id = ? AND action = ?')
        .bind(user.id, action)
        .all<{ details: string | null }>()
      return results.map((row) => JSON.parse(row.details ?? '{}') as Record<string, unknown>)
    }

    it('a reset without mfaCode is refused with mfa_required and changes nothing', async () => {
      await issueResetToken()
      await seedSessions()
      const hashBefore = await storedPasswordHash()

      const response = await resetWithCode('first-new-password')

      expect(response.status).toBe(400)
      expect(await response.json<{ code: string }>()).toMatchObject({ code: 'mfa_required' })
      expect(await storedPasswordHash()).toBe(hashBefore)
      expect(await usedTokenCount()).toBe(0)
      expect(await revokedSessionCount()).toBe(0)
    })

    it('a wrong mfaCode is refused with mfa_invalid, changes nothing and records a security alert', async () => {
      await issueResetToken()
      const hashBefore = await storedPasswordHash()

      const response = await resetWithCode('first-new-password', '000000')

      expect(response.status).toBe(400)
      expect(await response.json<{ code: string }>()).toMatchObject({ code: 'mfa_invalid' })
      expect(await storedPasswordHash()).toBe(hashBefore)
      expect(await usedTokenCount()).toBe(0)
      expect(await activityRows('security_alert')).toMatchObject([{ op: 'password-reset', reason: 'wrong-code' }])
    })

    it('the correct mfaCode resets the password, uses the token, revokes every session and logs the reset once', async () => {
      await issueResetToken()
      await seedSessions()
      const code = await testTotpCode(harness.clock.nowSeconds())

      const response = await resetWithCode('first-new-password', code)

      expect(response.status).toBe(200)
      expect(bcrypt.compareSync('first-new-password', await storedPasswordHash())).toBe(true)
      expect(await usedTokenCount()).toBe(1)
      expect(await revokedSessionCount()).toBe(2)
      expect(await activityRows('update')).toMatchObject([{ op: 'password-reset', mfa: true }])
    })

    it('the same token succeeds with the correct code after a refusal for a missing code', async () => {
      await issueResetToken()
      await resetWithCode('first-new-password')
      const code = await testTotpCode(harness.clock.nowSeconds())

      const response = await resetWithCode('first-new-password', code)

      expect(response.status).toBe(200)
      expect(await usedTokenCount()).toBe(1)
    })

    it('a user without MFA ignores a stray mfaCode and succeeds', async () => {
      await harness.db.prepare('DELETE FROM user_mfa').run()
      await issueResetToken()

      const response = await resetWithCode('first-new-password', '000000')

      expect(response.status).toBe(200)
      expect(bcrypt.compareSync('first-new-password', await storedPasswordHash())).toBe(true)
    })
  })
})
