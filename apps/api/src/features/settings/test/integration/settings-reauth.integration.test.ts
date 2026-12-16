// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Settings slice — strong re-authentication integration tier. Covers POST /api/settings/reauth against real D1:
 * the confirmation window it opens on the caller's session, and how that window is bound to the session, fixed in
 * length and closed by revocation. Enrolment and disabling are covered in settings-mfa.integration.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import {
  CANONICAL_USERS,
  createTestHarness,
  seedActiveMfaEnrolment,
  testTotpCode,
  type TestClient,
  type TestHarness,
} from '@beechcms/testing'
import { PASSWORD_ATTEMPT_LIMIT, sha256hex } from '@beechcms/core'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const editorUser = CANONICAL_USERS.editor
const FAR_FUTURE = 4_102_444_800 // 2100-01-01
const WINDOW_SECONDS = 300
const WRONG_CODE = '000000'
const NEW_PASSWORD = 'a-brand-new-password'

interface Problem {
  type: string
}

describe('settings slice — strong re-auth (real D1)', () => {
  let harness: TestHarness
  let editor: TestClient

  async function buildHarness(extraEnv: Record<string, unknown> = {}): Promise<TestHarness> {
    __resetSeedRegistryCache()
    return createTestHarness({
      db: env.DB,
      env: extraEnv,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
  }

  beforeEach(async () => {
    harness = await buildHarness()
    // Users outlive a single test (provisioning is INSERT OR IGNORE), so restore the canonical hash.
    await harness.db.batch([
      harness.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(editorUser.passwordHash, editorUser.id),
      harness.db.prepare('DELETE FROM refresh_tokens'),
      harness.db.prepare('DELETE FROM user_mfa'),
      harness.db.prepare('DELETE FROM activity_logs'),
      harness.db.prepare('DELETE FROM password_attempts'),
    ])
    const insertSession = 'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
    await harness.db.batch([
      harness.db.prepare(insertSession).bind('session-current', editorUser.id, 'hash-current', FAR_FUTURE, 1),
      harness.db.prepare(insertSession).bind('session-other', editorUser.id, 'hash-other', FAR_FUTURE, 1),
    ])
    editor = await harness.asUser('editor', { sessionId: 'session-current' })
  })

  async function confirmedUntil(sessionId: string): Promise<number | null | undefined> {
    const row = await harness.db
      .prepare('SELECT confirmed_until FROM refresh_tokens WHERE id = ?')
      .bind(sessionId)
      .first<{ confirmed_until: number | null }>()
    return row?.confirmed_until
  }

  async function passwordHash(): Promise<string | undefined> {
    const row = await harness.db
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .bind(editorUser.id)
      .first<{ password_hash: string }>()
    return row?.password_hash
  }

  async function mfaRow(): Promise<{ attempt_count: number; last_used_step: number | null } | null> {
    return harness.db
      .prepare('SELECT attempt_count, last_used_step FROM user_mfa WHERE user_id = ?')
      .bind(editorUser.id)
      .first<{ attempt_count: number; last_used_step: number | null }>()
  }

  /** A full window for the editor, as ten wrong sign-ins would leave it: the key is the hashed normalized email. */
  async function fillPasswordAttemptWindow(): Promise<void> {
    await harness.db
      .prepare('INSERT INTO password_attempts (account_key, attempt_count, window_started_at) VALUES (?, ?, ?)')
      .bind(await sha256hex(editorUser.email), PASSWORD_ATTEMPT_LIMIT.maxAttempts, harness.clock.nowSeconds())
      .run()
  }

  async function passwordAttemptRows(): Promise<number> {
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM password_attempts').first<{ n: number }>()
    return row!.n
  }

  async function reauthAlerts(): Promise<number> {
    const row = await harness.db
      .prepare("SELECT COUNT(*) AS n FROM activity_logs WHERE entity_id = ? AND action = 'security_alert' AND details LIKE '%\"op\":\"reauth\"%'")
      .bind(editorUser.id)
      .first<{ n: number }>()
    return row!.n
  }

  describe('POST /api/settings/reauth', () => {
    it('opens a five-minute window on the current session only for a user without MFA', async () => {
      const response = await editor.post('/api/settings/reauth', { password: editorUser.password })

      expect(response.status).toBe(200)
      expect(await response.json<{ expiresIn: number }>()).toEqual({ expiresIn: WINDOW_SECONDS })
      expect(await confirmedUntil('session-current')).toBe(harness.clock.nowSeconds() + WINDOW_SECONDS)
      expect(await confirmedUntil('session-other')).toBeNull()
    })

    it('a wrong password answers 403 invalid-credentials and opens no window', async () => {
      const response = await editor.post('/api/settings/reauth', { password: 'not-the-password' })

      expect(response.status).toBe(403)
      expect(await response.json<Problem>()).toMatchObject({ type: 'invalid-credentials' })
      expect(await confirmedUntil('session-current')).toBeNull()
    })

    it('active MFA with the password only answers 403 mfa-code-required and spends no attempt', async () => {
      await seedActiveMfaEnrolment(harness.db, editorUser.id)

      const response = await editor.post('/api/settings/reauth', { password: editorUser.password })

      expect(response.status).toBe(403)
      expect(await response.json<Problem>()).toMatchObject({ type: 'mfa-code-required' })
      expect((await mfaRow())?.attempt_count).toBe(0)
      expect(await confirmedUntil('session-current')).toBeNull()
    })

    it('active MFA with the password and the current code opens the window and burns the code step', async () => {
      await seedActiveMfaEnrolment(harness.db, editorUser.id)
      const code = await testTotpCode(harness.clock.nowSeconds())

      const response = await editor.post('/api/settings/reauth', { password: editorUser.password, code })

      expect(response.status).toBe(200)
      expect(await confirmedUntil('session-current')).toBe(harness.clock.nowSeconds() + WINDOW_SECONDS)
      expect((await mfaRow())?.last_used_step).not.toBeNull()
    })

    it('active MFA with a wrong code answers 403, records a reauth security alert and opens no window', async () => {
      await seedActiveMfaEnrolment(harness.db, editorUser.id)

      const response = await editor.post('/api/settings/reauth', { password: editorUser.password, code: WRONG_CODE })

      expect(response.status).toBe(403)
      expect(await response.json<Problem>()).toMatchObject({ type: 'invalid-credentials' })
      expect(await reauthAlerts()).toBe(1)
      expect(await confirmedUntil('session-current')).toBeNull()
    })

    it('a token without a session claim answers 403 session-required and changes no row', async () => {
      const withoutSession = await harness.asUser('editor')

      const response = await withoutSession.post('/api/settings/reauth', { password: editorUser.password })

      expect(response.status).toBe(403)
      expect(await response.json<Problem>()).toMatchObject({ type: 'session-required' })
      expect(await confirmedUntil('session-current')).toBeNull()
      expect(await confirmedUntil('session-other')).toBeNull()
    })

    it('a session claim whose row is revoked answers 403 session-required', async () => {
      await harness.db.prepare("UPDATE refresh_tokens SET revoked_at = 1 WHERE id = 'session-current'").run()

      const response = await editor.post('/api/settings/reauth', { password: editorUser.password })

      expect(response.status).toBe(403)
      expect(await response.json<Problem>()).toMatchObject({ type: 'session-required' })
      expect(await confirmedUntil('session-current')).toBeNull()
    })

    it('active MFA without the encryption key answers 503 mfa-unavailable and opens no window', async () => {
      const keyless = await buildHarness({ MFA_ENCRYPTION_KEY: '' })
      await seedActiveMfaEnrolment(keyless.db, editorUser.id)
      const keylessEditor = await keyless.asUser('editor', { sessionId: 'session-current' })

      const response = await keylessEditor.post('/api/settings/reauth', { password: editorUser.password, code: '123456' })

      expect(response.status).toBe(503)
      expect(await response.json<Problem>()).toMatchObject({ type: 'mfa-unavailable' })
      expect(await confirmedUntil('session-current')).toBeNull()
    })
  })

  describe('the password attempt window', () => {
    it('a window filled by sign-in attempts refuses the re-check with 429 rate-limited, even with the right password', async () => {
      await fillPasswordAttemptWindow()

      // Regression guard: re-checks must share the sign-in window, or a stolen access token buys fresh guesses.
      const response = await editor.post('/api/settings/reauth', { password: editorUser.password })

      expect(response.status).toBe(429)
      expect(await response.json<Problem>()).toMatchObject({ type: 'rate-limited' })
      expect(response.headers.get('Retry-After')).toBe(String(PASSWORD_ATTEMPT_LIMIT.windowSeconds))
      expect(await confirmedUntil('session-current')).toBeNull()
    })

    it('a right password on the re-check clears the window that sign-in uses', async () => {
      await harness.db
        .prepare('INSERT INTO password_attempts (account_key, attempt_count, window_started_at) VALUES (?, 3, ?)')
        .bind(await sha256hex(editorUser.email), harness.clock.nowSeconds())
        .run()

      const response = await editor.post('/api/settings/reauth', { password: editorUser.password })

      expect(response.status).toBe(200)
      expect(await passwordAttemptRows()).toBe(0)
    })
  })

  describe('the window it opens', () => {
    it('does not satisfy PUT /password from another session of the same user', async () => {
      await editor.post('/api/settings/reauth', { password: editorUser.password })
      const otherSession = await harness.asUser('editor', { sessionId: 'session-other' })

      // The window is bound to the session that earned it.
      const response = await otherSession.put('/api/settings/password', { newPassword: NEW_PASSWORD })

      expect(response.status).toBe(400)
      expect(await passwordHash()).toBe(editorUser.passwordHash)
    })

    it('has closed once five minutes passed, however it was used', async () => {
      await editor.post('/api/settings/reauth', { password: editorUser.password })
      harness.clock.advance(WINDOW_SECONDS * 1000)

      // The window is fixed: using it never extended it.
      const response = await editor.put('/api/settings/password', { newPassword: NEW_PASSWORD })

      expect(response.status).toBe(400)
      expect(await passwordHash()).toBe(editorUser.passwordHash)
    })

    it('is closed by revoking the session that earned it', async () => {
      await editor.post('/api/settings/reauth', { password: editorUser.password })
      await editor.delete('/api/settings/sessions/session-current')

      // Revocation closes the window, and a token whose session is gone cannot change the password at all.
      const response = await editor.put('/api/settings/password', { newPassword: NEW_PASSWORD })

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'session-required' })
      expect(await passwordHash()).toBe(editorUser.passwordHash)
    })
  })
})
