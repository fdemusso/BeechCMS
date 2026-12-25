// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Upload slice — DELETE /api/upload/:key delegation, integration tier.
 * Real D1 and R2 (Miniflare). Owner and media:delete_any rules are covered in media-permissions.integration.test.ts;
 * this suite pins that the route goes through the one deletion path and so refuses files in use.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import {
  CANONICAL_USERS,
  createEntryWith,
  createTestHarness,
  grantCustomRole,
  localMediaUrl,
  trackMediaFile,
  type TestClient,
  type TestHarness,
} from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
const FILE_KEY = 'upload-delete-file.png'

describe('upload slice — delete (real D1 + R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  let editor: TestClient

  const trackedRows = async () =>
    (await env.DB.prepare('SELECT COUNT(*) AS total FROM media_objects WHERE key = ?').bind(FILE_KEY).first<{ total: number }>())?.total

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // Custom roles (and their assignments, via FK cascade) outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    harness = await createTestHarness({
      db: env.DB,
      env: { ENV: 'development', MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:delete'])
    await bucket.put(FILE_KEY, new Uint8Array(16).fill(1))
    await trackMediaFile(env.DB, { key: FILE_KEY, uploadedBy: CANONICAL_USERS.editor.id })
    admin = await harness.asUser('admin')
    editor = await harness.asUser('editor')
  })

  it('refuses a file an entry uses with 409 media_file_in_use and keeps the row and the object', async () => {
    await createEntryWith(admin, 'posts', { title: 'Holder', image: localMediaUrl(FILE_KEY) })

    const response = await editor.delete(`/api/upload/${FILE_KEY}`)

    expect(response.status).toBe(409)
    expect(await response.json<{ error: string }>()).toEqual({ error: 'media_file_in_use' })
    expect(await trackedRows()).toBe(1)
    expect(await bucket.head(FILE_KEY)).not.toBeNull()
  })

  it('still deletes an unused own file with success true', async () => {
    const response = await editor.delete(`/api/upload/${FILE_KEY}`)

    expect(response.status).toBe(200)
    expect(await response.json<{ success: boolean }>()).toEqual({ success: true })
    expect(await trackedRows()).toBe(0)
    expect(await bucket.head(FILE_KEY)).toBeNull()
  })
})
