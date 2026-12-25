// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Setup slice — operator secret on first-run setup, integration tier. Outside `ENV=development` the
 * first administrator can only be created by a caller who holds `SETUP_TOKEN`.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const TOKEN = '5f0c2a9e7b1d4836a2c4e6f8091b3d5f7a9c1e3052746890abcdef1234567890'
const PROBLEMS = 'https://beechcms.dev/problems'

describe('setup slice — operator token integration (real D1)', () => {
  const account = {
    email: CANONICAL_USERS.admin.email,
    password: CANONICAL_USERS.admin.password,
    settings: { language: 'en', timezone: 'UTC', currency: 'EUR' },
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    await env.DB.prepare('DELETE FROM users').run()
    await env.DB.prepare('DELETE FROM site_settings').run()
    await env.DB.prepare('DELETE FROM setup_completed').run()
  })

  function deployment(bindings: Record<string, unknown>): Promise<TestHarness> {
    return createTestHarness({
      db: env.DB,
      users: [],
      env: bindings,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
  }

  function postSetup(harness: TestHarness, token?: string, body: string = JSON.stringify(account)): Promise<Response> {
    return harness.anonymous().request('/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token === undefined ? {} : { 'X-Setup-Token': token }) },
      body,
    })
  }

  async function countUsers(): Promise<number> {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
    return row?.n ?? -1
  }

  describe('POST /auth/setup', () => {
    it.each([
      ['no token', undefined],
      ['an empty token', ''],
      ['a wrong token of the same length', `${TOKEN.slice(0, -1)}1`],
      ['a prefix of the token', TOKEN.slice(0, 16)],
    ])('in production, a request with %s is refused with 403 and creates no account', async (_label, token) => {
      const harness = await deployment({ ENV: 'production', SETUP_TOKEN: TOKEN })

      const response = await postSetup(harness, token)

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: `${PROBLEMS}/setup-token-invalid` })
      expect(await countUsers()).toBe(0)
    })

    it('in production, the request carrying the configured token creates the administrator', async () => {
      const harness = await deployment({ ENV: 'production', SETUP_TOKEN: TOKEN })

      const response = await postSetup(harness, TOKEN)

      expect(response.status).toBe(201)
      expect(await countUsers()).toBe(1)
    })

    it.each([
      ['ENV=production', { ENV: 'production' }],
      ['ENV unset', { ENV: undefined }],
      ['an empty SETUP_TOKEN', { ENV: 'production', SETUP_TOKEN: '' }],
    ])('with %s and no usable token, setup is closed with 503 and creates no account', async (_label, bindings) => {
      const harness = await deployment(bindings)

      const response = await postSetup(harness, '')

      expect(response.status).toBe(503)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: `${PROBLEMS}/setup-token-not-configured` })
      expect(await countUsers()).toBe(0)
    })

    it('a request without the token is refused before the body is read', async () => {
      const harness = await deployment({ ENV: 'production', SETUP_TOKEN: TOKEN })

      const response = await postSetup(harness, undefined, '{not json')

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: `${PROBLEMS}/setup-token-invalid` })
    })

    it('an installation that already has an account answers setup-already-done, token or not', async () => {
      await postSetup(await deployment({ ENV: 'development' }))
      const harness = await createTestHarness({
        db: env.DB,
        users: [],
        env: { ENV: 'production' },
        createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
      })

      const response = await postSetup(harness)

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: `${PROBLEMS}/setup-already-done` })
      expect(await countUsers()).toBe(1)
    })
  })

  describe('GET /auth/setup', () => {
    it.each([
      ['not-required', { ENV: 'development' }],
      ['required', { ENV: 'production', SETUP_TOKEN: TOKEN }],
      ['not-configured', { ENV: 'production' }],
    ])('tells the wizard the token is %s, without returning it', async (state, bindings) => {
      const harness = await deployment(bindings)

      const response = await harness.anonymous().request('/auth/setup')

      expect(response.status).toBe(200)
      const text = await response.text()
      expect(JSON.parse(text)).toMatchObject({ needsSetup: true, environment: { setupToken: state } })
      expect(text).not.toContain(TOKEN)
    })
  })
})
