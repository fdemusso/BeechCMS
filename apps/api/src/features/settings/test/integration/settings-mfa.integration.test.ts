// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Settings slice — two-factor enrolment integration tier. Covers status, start, confirm and disable of
 * /api/settings/mfa against real D1 through the full middleware chain. The window rules themselves are covered in
 * settings-reauth.integration.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { generateTotpCode, totpStepAt, type MfaStatus } from '@beechcms/core'
import {
  CANONICAL_USERS,
  createTestHarness,
  seedActiveMfaEnrolment,
  testTotpCode,
  type TestClient,
  type TestHarness,
} from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const editorUser = CANONICAL_USERS.editor
const FAR_FUTURE = 4_102_444_800 // 2100-01-01
const WRONG_CODE = '000000'

interface Problem {
  type: string
}

interface EnrolmentStart {
  secret: string
  otpauthUri: string
}

interface MfaRow {
  status: string
  secret_ciphertext: string
}

describe('settings slice — two-factor enrolment (real D1)', () => {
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
    ])
    const insertSession = 'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
    await harness.db.batch([
      harness.db.prepare(insertSession).bind('session-current', editorUser.id, 'hash-current', FAR_FUTURE, 1),
      harness.db.prepare(insertSession).bind('session-other', editorUser.id, 'hash-other', FAR_FUTURE, 1),
    ])
    editor = await harness.asUser('editor', { sessionId: 'session-current' })
  })

  /** Starts an enrolment and answers its secret. */
  async function startEnrolment(client = editor): Promise<string> {
    const response = await client.post('/api/settings/mfa/enrolment')
    return (await response.json<EnrolmentStart>()).secret
  }

  async function openWindow(client = editor): Promise<void> {
    await client.post('/api/settings/reauth', { password: editorUser.password })
  }

  function codeFor(secret: string): Promise<string> {
    return generateTotpCode(secret, totpStepAt(harness.clock.nowSeconds()))
  }

  async function mfaRow(): Promise<MfaRow | null> {
    return harness.db
      .prepare('SELECT status, secret_ciphertext FROM user_mfa WHERE user_id = ?')
      .bind(editorUser.id)
      .first<MfaRow>()
  }

  async function revokedSessionIds(): Promise<string[]> {
    const { results } = await harness.db
      .prepare('SELECT id FROM refresh_tokens WHERE revoked_at IS NOT NULL ORDER BY id')
      .all<{ id: string }>()
    return results.map((row) => row.id)
  }

  async function opCount(op: string): Promise<number> {
    const row = await harness.db
      .prepare("SELECT COUNT(*) AS n FROM activity_logs WHERE entity_id = ? AND action = 'update' AND details LIKE ?")
      .bind(editorUser.id, `%"op":"${op}"%`)
      .first<{ n: number }>()
    return row!.n
  }

  describe('GET /api/settings/mfa', () => {
    it.each<[MfaStatus, () => Promise<unknown>]>([
      ['none', async () => undefined],
      ['pending', () => startEnrolment()],
      ['active', () => seedActiveMfaEnrolment(harness.db, editorUser.id)],
    ])('answers %s for the matching enrolment state', async (expected, arrange) => {
      await arrange()

      const response = await editor.get('/api/settings/mfa')

      expect(response.status).toBe(200)
      expect(await response.json<{ status: MfaStatus }>()).toEqual({ status: expected })
    })
  })

  describe('POST /api/settings/mfa/enrolment', () => {
    it('answers the secret once, uncached, and stores only a pending sealed row', async () => {
      const response = await editor.post('/api/settings/mfa/enrolment')

      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      const body = await response.json<EnrolmentStart>()
      expect(body.otpauthUri.startsWith('otpauth://totp/')).toBe(true)
      const row = await mfaRow()
      expect(row?.status).toBe('pending')
      expect(row?.secret_ciphertext).not.toContain(body.secret)
    })

    it('an active enrolment answers 409 and leaves the row unchanged', async () => {
      await seedActiveMfaEnrolment(harness.db, editorUser.id)
      const before = await mfaRow()

      const response = await editor.post('/api/settings/mfa/enrolment')

      expect(response.status).toBe(409)
      expect(await response.json<Problem>()).toMatchObject({ type: 'mfa-already-active' })
      expect(await mfaRow()).toEqual(before)
    })

    it('a missing encryption key answers 503 mfa-not-configured and writes no row', async () => {
      const keyless = await buildHarness({ MFA_ENCRYPTION_KEY: '' })
      const keylessEditor = await keyless.asUser('editor', { sessionId: 'session-current' })

      const response = await keylessEditor.post('/api/settings/mfa/enrolment')

      expect(response.status).toBe(503)
      expect(await response.json<Problem>()).toMatchObject({ type: 'mfa-not-configured' })
      expect(await mfaRow()).toBeNull()
    })
  })

  describe('POST /api/settings/mfa/enrolment/confirm', () => {
    it('without an open window answers 403 reauth-required and the row stays pending', async () => {
      const secret = await startEnrolment()

      const response = await editor.post('/api/settings/mfa/enrolment/confirm', { code: await codeFor(secret) })

      expect(response.status).toBe(403)
      expect(await response.json<Problem>()).toMatchObject({ type: 'reauth-required' })
      expect((await mfaRow())?.status).toBe('pending')
    })

    it('inside a window the valid code activates, keeps the current session and revokes the others', async () => {
      const secret = await startEnrolment()
      await openWindow()

      const response = await editor.post('/api/settings/mfa/enrolment/confirm', { code: await codeFor(secret) })

      expect(response.status).toBe(200)
      expect(await response.json<{ status: string }>()).toEqual({ status: 'active' })
      expect((await mfaRow())?.status).toBe('active')
      expect(await revokedSessionIds()).toEqual(['session-other'])
      expect(await opCount('mfa-enabled')).toBe(1)
    })

    it('a wrong code answers 400 mfa-invalid-code and the row stays pending', async () => {
      await startEnrolment()
      await openWindow()

      const response = await editor.post('/api/settings/mfa/enrolment/confirm', { code: WRONG_CODE })

      expect(response.status).toBe(400)
      expect(await response.json<Problem>()).toMatchObject({ type: 'mfa-invalid-code' })
      expect((await mfaRow())?.status).toBe('pending')
    })

    it('without a pending row answers 409 mfa-no-pending-enrolment', async () => {
      await openWindow()

      const response = await editor.post('/api/settings/mfa/enrolment/confirm', { code: WRONG_CODE })

      expect(response.status).toBe(409)
      expect(await response.json<Problem>()).toMatchObject({ type: 'mfa-no-pending-enrolment' })
      expect(await mfaRow()).toBeNull()
    })

    it('an enrolment made over HTTP makes the next sign-in answer mfaRequired', async () => {
      const secret = await startEnrolment()
      await openWindow()
      await editor.post('/api/settings/mfa/enrolment/confirm', { code: await codeFor(secret) })

      // Regression guard: an enrolment made over HTTP must engage the login gate.
      const response = await harness.anonymous().post('/auth/login', { email: editorUser.email, password: editorUser.password })

      expect(response.status).toBe(200)
      expect(await response.json<{ mfaRequired: boolean }>()).toMatchObject({ mfaRequired: true })
    })
  })

  describe('POST /api/settings/mfa/disable', () => {
    it('an active enrolment with the password and the code is removed, other sessions are revoked', async () => {
      await seedActiveMfaEnrolment(harness.db, editorUser.id)
      const code = await testTotpCode(harness.clock.nowSeconds())

      const response = await editor.post('/api/settings/mfa/disable', { password: editorUser.password, code })

      expect(response.status).toBe(200)
      expect(await response.json<{ status: string }>()).toEqual({ status: 'none' })
      expect(await mfaRow()).toBeNull()
      expect(await revokedSessionIds()).toEqual(['session-other'])
      expect(await opCount('mfa-disabled')).toBe(1)
    })

    it('an open window never replaces the code: password only answers 403 mfa-code-required', async () => {
      await seedActiveMfaEnrolment(harness.db, editorUser.id)
      await editor.post('/api/settings/reauth', { password: editorUser.password, code: await testTotpCode(harness.clock.nowSeconds()) })

      // Brief rule 10: the window never satisfies disabling.
      const response = await editor.post('/api/settings/mfa/disable', { password: editorUser.password })

      expect(response.status).toBe(403)
      expect(await response.json<Problem>()).toMatchObject({ type: 'mfa-code-required' })
      expect((await mfaRow())?.status).toBe('active')
    })

    it('a wrong code answers 403 invalid-credentials and the row stays active', async () => {
      await seedActiveMfaEnrolment(harness.db, editorUser.id)

      const response = await editor.post('/api/settings/mfa/disable', { password: editorUser.password, code: WRONG_CODE })

      expect(response.status).toBe(403)
      expect(await response.json<Problem>()).toMatchObject({ type: 'invalid-credentials' })
      expect((await mfaRow())?.status).toBe('active')
    })

    it('a pending enrolment is removed with the password alone and records no mfa-disabled entry', async () => {
      await startEnrolment()

      const response = await editor.post('/api/settings/mfa/disable', { password: editorUser.password })

      expect(response.status).toBe(200)
      expect(await mfaRow()).toBeNull()
      expect(await opCount('mfa-disabled')).toBe(0)
    })

    it('without an enrolment answers 404 mfa-not-enrolled', async () => {
      const response = await editor.post('/api/settings/mfa/disable', { password: editorUser.password })

      expect(response.status).toBe(404)
      expect(await response.json<Problem>()).toMatchObject({ type: 'mfa-not-enrolled' })
      expect(await mfaRow()).toBeNull()
    })
  })
})
