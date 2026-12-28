// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Draft slice — discarding an entry that was never published, integration tier.
 * Such an entry has no pending draft, so discarding it is a deletion: real D1 and the real permission
 * middleware show that it follows the rules of one.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, grantCustomRole, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

describe('draft slice — discard of a never-published entry (real D1)', () => {
  let harness: TestHarness
  let editor: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    editor = await harness.asUser('editor')
  })

  const grantEditor = (permissions: readonly string[]) =>
    grantCustomRole(env.DB, CANONICAL_USERS.editor.id, permissions, 'posts')

  async function createUnpublished(slug: string): Promise<string> {
    const admin = await harness.asUser('admin')
    const created = await admin.post('/api/content/posts', { title: 'Unpublished', slug, status: 'draft' })
    return (await created.json<{ id: string }>()).id
  }

  const stored = (id: string) =>
    env.DB.prepare('SELECT deleted_at FROM content_posts WHERE id = ?').bind(id).first<{ deleted_at: number | null }>()

  it('keeps the entry when the user may not delete entries', async () => {
    await grantEditor(['content:read', 'content:update'])
    const id = await createUnpublished('discard-refused')

    const response = await editor.delete(`/api/content/posts/${id}/draft`)

    expect(response.status).toBe(403)
    expect(await stored(id)).toEqual({ deleted_at: null })
  })

  it('moves the entry to the Trash when the user may delete entries', async () => {
    await grantEditor(['content:read', 'content:update', 'content:delete'])
    const id = await createUnpublished('discard-trashed')

    const response = await editor.delete(`/api/content/posts/${id}/draft`)

    expect(response.status).toBe(200)
    expect((await stored(id))?.deleted_at).toEqual(expect.any(Number))
  })
})
