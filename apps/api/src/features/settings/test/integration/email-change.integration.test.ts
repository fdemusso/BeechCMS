// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Settings slice — email change integration tier. The new address must count only once its link is used, by a session
 * of the same account, and nothing the caller sees may tell that an address belongs to someone else.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import {
  CANONICAL_USERS,
  CollectingExecutionContext,
  createTestHarness,
  seedActiveMfaEnrolment,
  testTotpCode,
  type TestClient,
  type TestHarness,
} from '@beechcms/testing'
import { sha256hex } from '@beechcms/core'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const user = CANONICAL_USERS.editor
const otherUser = CANONICAL_USERS.viewer
const FAR_FUTURE = 4_102_444_800 // 2100-01-01
const NEW_EMAIL = 'new-address@beech.test'
const ROUTE = '/api/settings/email-change'
const CONFIRM_SUBJECT = 'Confirm your new email for Beech CMS'
const REQUESTED_SUBJECT = 'Someone asked to change the email of your Beech CMS account'
const CHANGED_SUBJECT = 'The email of your Beech CMS account has been changed'

interface SentEmail {
  to: string[]
  subject: string
  html: string
}

interface Pending {
  pending: { newEmail: string; expiresAt: number } | null
}

describe('settings slice — email change (real D1)', () => {
  // Resend is the one outside service: its endpoint is stubbed, the provider code is not.
  const resend = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'))
  let harness: TestHarness
  let executionCtx: CollectingExecutionContext
  let editor: TestClient

  beforeEach(async () => {
    resend.mockClear()
    vi.stubGlobal('fetch', resend)
    await signIn()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function signIn(mailEnv: Record<string, string> = { EMAIL_API_KEY: 'email-key' }): Promise<void> {
    __resetSeedRegistryCache()
    // Users outlive a single test and this suite renames them. Everything of theirs goes with them.
    await env.DB.prepare('DELETE FROM users').run()
    harness = await createTestHarness({
      db: env.DB,
      env: { ...mailEnv, APP_URL: 'https://cms.test' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.batch([
      harness.db.prepare('DELETE FROM password_attempts'),
      harness.db.prepare('DELETE FROM activity_logs'),
      ...[['session-current', user.id], ['session-other', user.id], ['session-viewer', otherUser.id]].map(([id, userId]) =>
        harness.db
          .prepare('INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(id, userId, `hash-${id}`, FAR_FUTURE, 1)),
    ])
    executionCtx = new CollectingExecutionContext()
    editor = (await harness.asUser('editor', { sessionId: 'session-current' })).withExecutionContext(executionCtx)
  }

  function sentEmails(): SentEmail[] {
    return resend.mock.calls.map(([, init]) => JSON.parse(String(init.body)) as SentEmail)
  }

  /** Asks for the change and returns the token of the link that reached the new address. */
  async function requestChange(newEmail = NEW_EMAIL): Promise<string> {
    resend.mockClear()
    const response = await editor.post(ROUTE, { newEmail, currentPassword: user.password })
    await executionCtx.settle()
    expect(response.status).toBe(200)
    const token = sentEmails().find((email) => email.subject === CONFIRM_SUBJECT)?.html.match(/confirm-email\?token=([0-9a-f]+)/)?.[1]
    if (!token) throw new Error('No confirmation link was sent')
    return token
  }

  async function storedEmail(userId: string = user.id): Promise<string | undefined> {
    return (await harness.db.prepare('SELECT email FROM users WHERE id = ?').bind(userId).first<{ email: string }>())?.email
  }

  async function activeSessions(): Promise<string[]> {
    const rows = await harness.db
      .prepare('SELECT id FROM refresh_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY id')
      .bind(user.id)
      .all<{ id: string }>()
    return rows.results.map((row) => row.id)
  }

  async function pendingRequests(): Promise<number> {
    return (await harness.db.prepare('SELECT COUNT(*) AS n FROM email_change_requests').first<{ n: number }>())?.n ?? -1
  }

  describe('request', () => {
    it('keeps the old address, mails the link to the new one and tells the old one', async () => {
      const response = await editor.post(ROUTE, { newEmail: `  ${NEW_EMAIL.toUpperCase()} `, currentPassword: user.password })
      await executionCtx.settle()

      expect(response.status).toBe(200)
      expect(await response.json<Pending>()).toEqual({ pending: { newEmail: NEW_EMAIL, expiresAt: expect.any(Number) } })
      expect(await storedEmail()).toBe(user.email)
      expect(await activeSessions()).toEqual(['session-current', 'session-other'])

      const emails = sentEmails()
      expect(emails).toHaveLength(2)
      const link = emails.find((email) => email.to[0] === NEW_EMAIL)
      const notice = emails.find((email) => email.to[0] === user.email)
      expect(link?.subject).toBe(CONFIRM_SUBJECT)
      expect(link?.html).toContain('https://cms.test/admin/confirm-email?token=')
      expect(link?.html).not.toContain(user.email)
      expect(notice?.subject).toBe(REQUESTED_SUBJECT)
      expect(notice?.html).not.toContain(NEW_EMAIL)
    })

    it('stores the link as a hash, and the activity log gets neither the new address nor the token', async () => {
      const token = await requestChange()

      const row = await harness.db.prepare('SELECT * FROM email_change_requests').first<{ token_hash: string }>()
      expect(row?.token_hash).toBe(await sha256hex(token))
      const log = JSON.stringify((await harness.db.prepare('SELECT * FROM activity_logs').all()).results)
      expect(log).toContain('email-change-requested')
      expect(log).not.toContain(NEW_EMAIL)
      expect(log).not.toContain(token)
    })

    it("another account's address gets the answer of a free one, and no email", async () => {
      const free = await editor.post(ROUTE, { newEmail: NEW_EMAIL, currentPassword: user.password })
      await executionCtx.settle()
      resend.mockClear()

      const taken = await editor.post(ROUTE, { newEmail: otherUser.email, currentPassword: user.password })
      await executionCtx.settle()

      expect(taken.status).toBe(free.status)
      expect(Object.keys((await taken.json<Pending>()).pending ?? {})).toEqual(Object.keys((await free.json<Pending>()).pending ?? {}))
      expect(await (await editor.get(ROUTE)).json<Pending>()).toMatchObject({ pending: { newEmail: otherUser.email } })
      expect(sentEmails().map((email) => email.to)).toEqual([[user.email]])
    })

    it.each(['admin@example..com', 'admin@.example.com', 'admin@example.com.', `${'a'.repeat(244)}@beech.test`])(
      'refuses the address %s, as account creation does',
      async (newEmail) => {
        const response = await editor.post(ROUTE, { newEmail, currentPassword: user.password })

        expect(response.status).toBe(400)
        expect(await pendingRequests()).toBe(0)
      },
    )

    it('refuses the address the account already has', async () => {
      const response = await editor.post(ROUTE, { newEmail: user.email.toUpperCase(), currentPassword: user.password })

      expect(response.status).toBe(400)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'email-unchanged' })
    })

    it.each([
      ['no password', {}, 'reauth-required'],
      ['a wrong password', { currentPassword: 'not-the-password' }, 'invalid-credentials'],
    ])('with %s answers 403 and sends nothing', async (_label, credentials, type) => {
      const response = await editor.post(ROUTE, { newEmail: NEW_EMAIL, ...credentials })
      await executionCtx.settle()

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type })
      expect(await pendingRequests()).toBe(0)
      expect(resend).not.toHaveBeenCalled()
    })

    it('from a token without a dashboard session answers 403 session-required', async () => {
      const withoutSession = await harness.asUser('editor')

      const response = await withoutSession.post(ROUTE, { newEmail: NEW_EMAIL, currentPassword: user.password })

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'session-required' })
    })

    it('with two-factor active needs the current code too', async () => {
      await seedActiveMfaEnrolment(harness.db, user.id)
      const mfaCode = await testTotpCode(harness.clock.nowSeconds())

      const withoutCode = await editor.post(ROUTE, { newEmail: NEW_EMAIL, currentPassword: user.password })
      const withCode = await editor.post(ROUTE, { newEmail: NEW_EMAIL, currentPassword: user.password, mfaCode })

      expect(withoutCode.status).toBe(403)
      expect(await withoutCode.json<{ type: string }>()).toMatchObject({ type: 'mfa-code-required' })
      expect(withCode.status).toBe(200)
    })

    it('inside an open confirmation window needs no password', async () => {
      await editor.post('/api/settings/reauth', { password: user.password })

      const response = await editor.post(ROUTE, { newEmail: NEW_EMAIL })

      expect(response.status).toBe(200)
      expect(await pendingRequests()).toBe(1)
    })

    it('without an email provider answers 503 before checking the password', async () => {
      await signIn({})

      const response = await editor.post(ROUTE, { newEmail: NEW_EMAIL, currentPassword: 'not-the-password' })

      expect(response.status).toBe(503)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'email-not-configured' })
      expect(await pendingRequests()).toBe(0)
    })

    it('the fourth request in a row answers 429 and keeps the third one', async () => {
      for (const index of [1, 2, 3]) await requestChange(`address-${index}@beech.test`)

      const response = await editor.post(ROUTE, { newEmail: NEW_EMAIL, currentPassword: user.password })

      expect(response.status).toBe(429)
      expect(response.headers.get('Retry-After')).toMatch(/^\d+$/)
      expect(await (await editor.get(ROUTE)).json<Pending>()).toMatchObject({ pending: { newEmail: 'address-3@beech.test' } })
    })
  })

  describe('confirmation', () => {
    it('stores the new address, closes the other sessions and tells the old address', async () => {
      const token = await requestChange()
      resend.mockClear()

      const response = await editor.post(`${ROUTE}/confirm`, { token })
      await executionCtx.settle()

      expect(response.status).toBe(200)
      expect(await response.json<{ email: string }>()).toEqual({ email: NEW_EMAIL })
      expect(await storedEmail()).toBe(NEW_EMAIL)
      expect(await activeSessions()).toEqual(['session-current'])
      expect(await pendingRequests()).toBe(0)
      const [notice, ...others] = sentEmails()
      expect(others).toEqual([])
      expect(notice).toMatchObject({ to: [user.email], subject: CHANGED_SUBJECT })
      expect(notice.html).not.toContain(NEW_EMAIL)
      const signIns = await Promise.all([NEW_EMAIL, user.email].map((email) => harness.anonymous().post('/auth/login', { email, password: user.password })))
      expect(signIns.map((signInResponse) => signInResponse.status)).toEqual([200, 401])
    })

    it('voids the reset links mailed to the old address', async () => {
      const token = await requestChange()
      await harness.db
        .prepare('INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
        .bind('reset-old-address', user.id, 'hash-reset-old-address', FAR_FUTURE)
        .run()

      const response = await editor.post(`${ROUTE}/confirm`, { token })

      expect(response.status).toBe(200)
      const reset = await harness.db.prepare('SELECT used_at FROM password_reset_tokens WHERE id = ?').bind('reset-old-address').first<{ used_at: number | null }>()
      expect(reset?.used_at).not.toBeNull()
    })

    it('two confirmations of the same link at once change the address once', async () => {
      const token = await requestChange()

      const responses = await Promise.all([1, 2].map(() => editor.post(`${ROUTE}/confirm`, { token })))

      expect(responses.map((response) => response.status).sort()).toEqual([200, 400])
    })

    type Spoil = (token: string) => Promise<unknown>
    const spoilers: Array<[string, Spoil]> = [
      ['expired', () => harness.db.prepare('UPDATE email_change_requests SET expires_at = 1').run()],
      ['cancelled', () => editor.delete(ROUTE)],
      ['replaced by a later request', () => requestChange('later@beech.test')],
      ['cancelled by a password change', () => editor.put('/api/settings/password', { currentPassword: user.password, newPassword: 'a-brand-new-password' })],
      ['for an address that another account took meanwhile', () => harness.db.prepare('UPDATE users SET email = ? WHERE id = ?').bind('New-Address@beech.test', otherUser.id).run()],
    ]

    it.each(spoilers)('a link %s answers 400 and changes nothing', async (_label, spoil) => {
      const token = await requestChange()
      await spoil(token)
      const sessionsBefore = await activeSessions()

      const response = await editor.post(`${ROUTE}/confirm`, { token })

      expect(response.status).toBe(400)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'email-change-invalid' })
      expect(await storedEmail()).toBe(user.email)
      expect(await activeSessions()).toEqual(sessionsBefore)
    })

    it('a link opened by another account changes neither account', async () => {
      const token = await requestChange()
      const viewer = await harness.asUser('viewer', { sessionId: 'session-viewer' })

      const response = await viewer.post(`${ROUTE}/confirm`, { token })

      expect(response.status).toBe(400)
      expect(await storedEmail()).toBe(user.email)
      expect(await storedEmail(otherUser.id)).toBe(otherUser.email)
      expect(await pendingRequests()).toBe(1)
    })

    it('without signing in answers 401', async () => {
      const token = await requestChange()

      const response = await harness.anonymous().post(`${ROUTE}/confirm`, { token })

      expect(response.status).toBe(401)
      expect(await storedEmail()).toBe(user.email)
    })
  })

  describe('pending request', () => {
    it('is null before a request and after its expiry', async () => {
      const before = await (await editor.get(ROUTE)).json<Pending>()
      await requestChange()
      await harness.db.prepare('UPDATE email_change_requests SET expires_at = 1').run()

      const after = await (await editor.get(ROUTE)).json<Pending>()

      expect([before, after]).toEqual([{ pending: null }, { pending: null }])
    })

    it('a cancellation is recorded once, and repeating it answers the same', async () => {
      await requestChange()

      const responses = [await editor.delete(ROUTE), await editor.delete(ROUTE)]
      await executionCtx.settle()

      expect(responses.map((response) => response.status)).toEqual([200, 200])
      const logged = await harness.db
        .prepare("SELECT COUNT(*) AS n FROM activity_logs WHERE details LIKE '%email-change-cancelled%'")
        .first<{ n: number }>()
      expect(logged?.n).toBe(1)
    })
  })

  it('the profile form refuses an email instead of ignoring it', async () => {
    const response = await editor.put('/api/settings/profile', { name: 'Changed name', email: NEW_EMAIL })

    expect(response.status).toBe(400)
    expect(await storedEmail()).toBe(user.email)
  })
})
