// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Settings slice — account language integration tier. Covers PUT /api/settings/language and the value GET /me
 * reports, against real D1. The emails written in that language are covered by security-emails.integration.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const PATH = '/api/settings/language'

describe('settings slice — account language (real D1)', () => {
  let harness: TestHarness

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    // The harness seeds users with INSERT OR IGNORE, so rows outlive a test.
    await env.DB.prepare('UPDATE users SET language = NULL').run()
  })

  async function storedLanguage(userId: string): Promise<string | null | undefined> {
    const row = await harness.db.prepare('SELECT language FROM users WHERE id = ?').bind(userId).first<{ language: string | null }>()
    return row?.language
  }

  it('an account whose language was never recorded reads null', async () => {
    const viewer = await harness.asUser('viewer')

    const response = await viewer.get('/api/settings/me')

    expect(response.status).toBe(200)
    expect((await response.json<{ language: string | null }>()).language).toBeNull()
  })

  it("stores the caller's language and leaves the other accounts alone", async () => {
    // The viewer has no RBAC assignment: being authenticated is enough.
    const viewer = await harness.asUser('viewer')

    const response = await viewer.put(PATH, { language: 'fr' })

    expect(response.status).toBe(200)
    expect(await response.json<{ language: string }>()).toEqual({ language: 'fr' })
    expect(await storedLanguage(CANONICAL_USERS.viewer.id)).toBe('fr')
    expect(await storedLanguage(CANONICAL_USERS.editor.id)).toBeNull()
  })

  it.each([['a language without translations', { language: 'pt' }], ['a missing language', {}]])(
    '%s answers 400 and stores nothing',
    async (_cause, body) => {
      const viewer = await harness.asUser('viewer')

      const response = await viewer.put(PATH, body)

      expect(response.status).toBe(400)
      expect(await storedLanguage(CANONICAL_USERS.viewer.id)).toBeNull()
    },
  )
})
