// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, seedActiveMfaEnrolment, testTotpCode, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

// Account writes must reject every address login rejects, before changing persisted state.
const invalidEmails = ['admin@example..com', 'admin@.example.com', 'admin@example.com.', `${'a'.repeat(244)}@beech.test`]
// Login's existing limit is 254 characters, including the 11-character domain suffix.
const validEmails = [CANONICAL_USERS.viewer.email, `${'a'.repeat(243)}@beech.test`]

const FAR_FUTURE = 4_102_444_800 // 2100-01-01
const NEW_EMAIL = 'new-address@beech.test'

describe('settings slice — integration (real D1)', () => {
  let harness: TestHarness
  let editor: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // The harness inserts users only if absent; reset changed emails and sessions between cases.
    await env.DB.prepare('DELETE FROM users').run()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    editor = await harness.asUser('editor', { sessionId: 'session-a' })
    await harness.db.prepare('DELETE FROM refresh_tokens').run()
    await harness.db.prepare('DELETE FROM user_mfa').run()
    await harness.db
      .prepare('INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind('session-a', CANONICAL_USERS.editor.id, 'hash-a', FAR_FUTURE, 1)
      .run()
  })

  async function storedProfile() {
    return harness.db.prepare('SELECT email, name FROM users WHERE id = ?')
      .bind(CANONICAL_USERS.editor.id).first<{ email: string; name: string }>()
  }

  const unchangedProfile = { email: CANONICAL_USERS.editor.email, name: CANONICAL_USERS.editor.name }

  it.each(invalidEmails)('rejects profile address %s and keeps the entire profile unchanged', async (email) => {
    const payload = { email, name: 'Changed name' }

    const response = await editor.put('/api/settings/profile', payload)

    expect(response.status).toBe(400)
    expect(await response.json<{ type: string }>()).toMatchObject({ type: 'bad-request' })

    const user = await harness.db.prepare('SELECT email, name FROM users WHERE id = ?')
      .bind(CANONICAL_USERS.editor.id).first<{ email: string; name: string }>()
    expect(user).toEqual({ email: CANONICAL_USERS.editor.email, name: CANONICAL_USERS.editor.name })
  })

  it.each(validEmails)('logs in after updating the profile address to %s', async (email) => {
    // The viewer address is the replacement, so release its canonical account first.
    await harness.db.prepare('DELETE FROM users WHERE id = ?').bind(CANONICAL_USERS.viewer.id).run()
    const updated = await editor.put('/api/settings/profile', {
      email: `  ${email.toUpperCase()}  `,
      currentPassword: CANONICAL_USERS.editor.password,
    })
    expect(updated.status).toBe(200)

    const response = await harness.anonymous().post('/auth/login', { email, password: CANONICAL_USERS.editor.password })

    expect(response.status).toBe(200)
    expect(await response.json<{ token: string }>()).toMatchObject({ token: expect.any(String) })

    const user = await harness.db.prepare('SELECT email FROM users WHERE id = ?')
      .bind(CANONICAL_USERS.editor.id).first<{ email: string }>()
    expect(user).toEqual({ email })
    expect(await harness.db.prepare('SELECT COUNT(*) AS n FROM refresh_tokens WHERE user_id = ?')
      .bind(CANONICAL_USERS.editor.id).first<{ n: number }>()).toEqual({ n: 2 })
  })

  it.each([
    ['no password', {}, 'reauth-required'],
    ['a wrong password', { currentPassword: 'not-the-password' }, 'invalid-credentials'],
  ])('a new email with %s answers 403 and keeps the entire profile unchanged', async (_label, credentials, type) => {
    const response = await editor.put('/api/settings/profile', { email: NEW_EMAIL, name: 'Changed name', ...credentials })

    expect(response.status).toBe(403)
    expect(await response.json<{ type: string }>()).toMatchObject({ type })
    expect(await storedProfile()).toEqual(unchangedProfile)
  })

  it('a new email from a token without a dashboard session answers 403 session-required', async () => {
    const withoutSession = await harness.asUser('editor')

    const response = await withoutSession.put('/api/settings/profile', {
      email: NEW_EMAIL,
      currentPassword: CANONICAL_USERS.editor.password,
    })

    expect(response.status).toBe(403)
    expect(await response.json<{ type: string }>()).toMatchObject({ type: 'session-required' })
    expect(await storedProfile()).toEqual(unchangedProfile)
  })

  it('a new email inside an open confirmation window is stored without the password', async () => {
    await editor.post('/api/settings/reauth', { password: CANONICAL_USERS.editor.password })

    const response = await editor.put('/api/settings/profile', { email: NEW_EMAIL })

    expect(response.status).toBe(200)
    expect(await storedProfile()).toMatchObject({ email: NEW_EMAIL })
  })

  it('active MFA without a code answers 403 mfa-code-required and keeps the email', async () => {
    await seedActiveMfaEnrolment(harness.db, CANONICAL_USERS.editor.id)

    const response = await editor.put('/api/settings/profile', {
      email: NEW_EMAIL,
      currentPassword: CANONICAL_USERS.editor.password,
    })

    expect(response.status).toBe(403)
    expect(await response.json<{ type: string }>()).toMatchObject({ type: 'mfa-code-required' })
    expect(await storedProfile()).toEqual(unchangedProfile)
  })

  it('active MFA with the password and the current code stores the new email', async () => {
    await seedActiveMfaEnrolment(harness.db, CANONICAL_USERS.editor.id)
    const mfaCode = await testTotpCode(harness.clock.nowSeconds())

    const response = await editor.put('/api/settings/profile', {
      email: NEW_EMAIL,
      currentPassword: CANONICAL_USERS.editor.password,
      mfaCode,
    })

    expect(response.status).toBe(200)
    expect(await storedProfile()).toMatchObject({ email: NEW_EMAIL })
  })

  // The dashboard form always sends the email, so a name change must not ask for the password.
  it('the current email in another case saves the name without the password', async () => {
    const response = await editor.put('/api/settings/profile', {
      email: CANONICAL_USERS.editor.email.toUpperCase(),
      name: 'Changed name',
    })

    expect(response.status).toBe(200)
    expect(await storedProfile()).toEqual({ email: CANONICAL_USERS.editor.email, name: 'Changed name' })
  })
})
