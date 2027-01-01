// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Settings slice — security emails integration tier. Covers the emails an account owner gets for a password change,
 * for two-factor being turned on or off and for a lockout during re-authentication, against real D1. The lockout
 * emails of the sign-in are covered in the auth slice, the reset one in the password-reset slice.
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
import { PASSWORD_ATTEMPT_LIMIT, generateTotpCode, sha256hex, totpStepAt } from '@beechcms/core'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const user = CANONICAL_USERS.editor
const FAR_FUTURE = 4_102_444_800 // 2100-01-01
const NEW_PASSWORD = 'a-brand-new-password'

interface SentEmail {
  to: string[]
  subject: string
  html: string
}

describe('settings slice — security emails (real D1)', () => {
  // Resend is the one outside service: its endpoint is stubbed, the provider code is not.
  const resend = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'))
  let harness: TestHarness
  let executionCtx: CollectingExecutionContext

  beforeEach(() => {
    resend.mockReset()
    resend.mockImplementation(async () => new Response('{}'))
    vi.stubGlobal('fetch', resend)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function signedInEditor(mailEnv: Record<string, string> = { EMAIL_API_KEY: 'email-key' }): Promise<TestClient> {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { ...mailEnv, APP_URL: 'https://cms.test' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    // Users outlive a single test (provisioning is INSERT OR IGNORE), so restore the canonical row.
    await harness.db.batch([
      harness.db.prepare("UPDATE users SET password_hash = ?, language = 'de' WHERE id = ?").bind(user.passwordHash, user.id),
      harness.db.prepare('DELETE FROM refresh_tokens'),
      harness.db.prepare('DELETE FROM user_mfa'),
      harness.db.prepare('DELETE FROM password_attempts'),
      harness.db
        .prepare('INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind('session-current', user.id, 'hash-current', FAR_FUTURE, 1),
    ])
    executionCtx = new CollectingExecutionContext()
    return (await harness.asUser('editor', { sessionId: 'session-current' })).withExecutionContext(executionCtx)
  }

  function sentEmails(): SentEmail[] {
    return resend.mock.calls.map(([, init]) => JSON.parse(String(init.body)) as SentEmail)
  }

  async function storedPasswordHash(): Promise<string | undefined> {
    const row = await harness.db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string }>()
    return row?.password_hash
  }

  it("a password change emails the owner in their language, without either password", async () => {
    const editor = await signedInEditor()

    const response = await editor.put('/api/settings/password', { currentPassword: user.password, newPassword: NEW_PASSWORD })
    await executionCtx.settle()

    expect(response.status).toBe(200)
    const [email, ...others] = sentEmails()
    expect(others).toEqual([])
    expect(email).toMatchObject({ to: [user.email], subject: 'Ihr Beech CMS-Passwort wurde geändert' })
    expect(email.html).toContain('https://cms.test/admin/forgot-password')
    expect(email.html).not.toContain(NEW_PASSWORD)
    expect(email.html).not.toContain(user.password)
  })

  it('an account with no recorded language gets the default language of the site', async () => {
    const editor = await signedInEditor()
    await harness.db.prepare('UPDATE users SET language = NULL WHERE id = ?').bind(user.id).run()

    const response = await editor.put('/api/settings/password', { currentPassword: user.password, newPassword: NEW_PASSWORD })
    await executionCtx.settle()

    expect(response.status).toBe(200)
    expect(sentEmails().map((email) => email.subject)).toEqual(['Your Beech CMS password has been changed'])
  })

  it('a provider that refuses the email does not undo the password change', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const editor = await signedInEditor()
    resend.mockImplementation(async () => new Response(user.email, { status: 403 }))

    const response = await editor.put('/api/settings/password', { currentPassword: user.password, newPassword: NEW_PASSWORD })
    await executionCtx.settle()

    expect(response.status).toBe(200)
    expect(await storedPasswordHash()).not.toBe(user.passwordHash)
    expect(JSON.stringify(log.mock.calls)).toContain('password-changed')
    expect(JSON.stringify(log.mock.calls)).not.toContain(user.email)
    log.mockRestore()
  })

  it('without an email provider the password still changes and nothing is sent', async () => {
    const editor = await signedInEditor({})

    const response = await editor.put('/api/settings/password', { currentPassword: user.password, newPassword: NEW_PASSWORD })
    await executionCtx.settle()

    expect(response.status).toBe(200)
    expect(await storedPasswordHash()).not.toBe(user.passwordHash)
    expect(resend).not.toHaveBeenCalled()
  })

  it('turning two-factor on emails the owner, without the setup key', async () => {
    const editor = await signedInEditor()
    const enrolment = await editor.post('/api/settings/mfa/enrolment')
    const { secret } = await enrolment.json<{ secret: string }>()
    await editor.post('/api/settings/reauth', { password: user.password })
    const code = await generateTotpCode(secret, totpStepAt(harness.clock.nowSeconds()))

    const response = await editor.post('/api/settings/mfa/enrolment/confirm', { code })
    await executionCtx.settle()

    expect(response.status).toBe(200)
    const emails = sentEmails()
    expect(emails.map((email) => email.subject)).toEqual(['Die Zwei-Faktor-Authentifizierung ist für Ihr Beech CMS-Konto eingeschaltet'])
    expect(emails[0].html).not.toContain(secret)
    expect(emails[0].html).not.toContain(code)
  })

  it('turning two-factor off emails the owner, without the code', async () => {
    const editor = await signedInEditor()
    await seedActiveMfaEnrolment(harness.db, user.id)
    const code = await testTotpCode(harness.clock.nowSeconds())

    const response = await editor.post('/api/settings/mfa/disable', { password: user.password, code })
    await executionCtx.settle()

    expect(response.status).toBe(200)
    const emails = sentEmails()
    expect(emails.map((email) => email.subject)).toEqual(['Die Zwei-Faktor-Authentifizierung ist für Ihr Beech CMS-Konto ausgeschaltet'])
    expect(emails[0].html).not.toContain(code)
  })

  it('a re-authentication that finds the password window just filled emails the owner once', async () => {
    const editor = await signedInEditor()
    await harness.db
      .prepare('INSERT INTO password_attempts (account_key, attempt_count, window_started_at) VALUES (?, ?, ?)')
      .bind(await sha256hex(user.email), PASSWORD_ATTEMPT_LIMIT.maxAttempts, harness.clock.nowSeconds())
      .run()

    const first = await editor.post('/api/settings/reauth', { password: user.password })
    const second = await editor.post('/api/settings/reauth', { password: user.password })
    await executionCtx.settle()

    expect([first.status, second.status]).toEqual([429, 429])
    expect(sentEmails().map((email) => email.subject)).toEqual(['Zu viele falsche Passwörter für Ihr Beech CMS-Konto'])
  })
})
