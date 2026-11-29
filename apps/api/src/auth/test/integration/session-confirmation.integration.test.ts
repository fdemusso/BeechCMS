// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Auth slice — integration tier. The auth slice's side of the confirmation window: sign-in and refresh stamp the
 * session id into the access token, and refresh carries the window over. The window rules themselves are covered
 * by the settings suites.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestHarness } from '@beechcms/testing'
import { sha256hex } from '@beechcms/core'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const editor = CANONICAL_USERS.editor
const FAR_FUTURE = 4_102_444_800 // 2100-01-01
const OPAQUE_REFRESH_TOKEN = 'opaque-refresh-token-for-rotation'
const CONFIRMED_UNTIL = 1_900_000_000

interface TokenRow {
  id: string
  revoked_at: number | null
  confirmed_until: number | null
}

describe('auth slice — session confirmation (real D1)', () => {
  let harness: TestHarness

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM refresh_tokens').run()
    await harness.db.prepare('UPDATE users SET is_active = 1').run()
  })

  async function tokenRows(): Promise<TokenRow[]> {
    const { results } = await harness.db
      .prepare('SELECT id, revoked_at, confirmed_until FROM refresh_tokens WHERE user_id = ? ORDER BY created_at, id')
      .bind(editor.id)
      .all<TokenRow>()
    return results
  }

  it('POST /auth/login issues a token whose sid is the id of the one refresh row written', async () => {
    const response = await harness.anonymous().post('/auth/login', { email: editor.email, password: editor.password })

    expect(response.status).toBe(200)
    const { token } = await response.json<{ token: string }>()
    const claims = await harness.tokenService.verify(token)
    const rows = await tokenRows()
    expect(rows).toHaveLength(1)
    expect(claims?.sid).toBe(rows[0].id)
  })

  it('POST /auth/refresh copies confirmed_until to the new row and stamps the new row id as sid', async () => {
    await harness.db
      .prepare('INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at, confirmed_until) VALUES (?, ?, ?, ?, ?, ?)')
      .bind('session-old', editor.id, await sha256hex(OPAQUE_REFRESH_TOKEN), FAR_FUTURE, 1, CONFIRMED_UNTIL)
      .run()

    const response = await harness.anonymous().post('/auth/refresh', undefined, { headers: { Cookie: `refresh_token=${OPAQUE_REFRESH_TOKEN}` } })

    expect(response.status).toBe(200)
    const { token } = await response.json<{ token: string }>()
    const claims = await harness.tokenService.verify(token)
    const rows = await tokenRows()
    const rotated = rows.find((row) => row.id !== 'session-old')
    expect(rotated?.confirmed_until).toBe(CONFIRMED_UNTIL)
    expect(rows.find((row) => row.id === 'session-old')?.revoked_at).not.toBeNull()
    expect(claims?.sid).toBe(rotated?.id)
  })
})
