// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { MEDIA_LIBRARY_ERRORS, type MediaLibraryFilesResponse } from '@beechcms/core'
import { CANONICAL_USERS, createTestHarness, trackMediaFile, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
const UNUSED_FILES = '/api/media-library/files?unused=true'
const DELETE_FILES = '/api/media-library/files/delete'
// `users` is read by exactly one query: the content scan, which scans it on every run (avatars).
const CONTENT_SCAN_SQL = 'SELECT id, avatar_url FROM users WHERE avatar_url IS NOT NULL'
const REFERENCED_KEY = 'avatar-reviewed.png'

describe('media-library slice — usage scan cache (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let contentScans: number

  /** Real D1, with every content scan counted. */
  function countingDatabase(database: D1Database): D1Database {
    return new Proxy(database, {
      get(target, property) {
        const member = Reflect.get(target, property, target)
        if (property !== 'prepare') return typeof member === 'function' ? member.bind(target) : member
        return (sql: string) => {
          if (sql === CONTENT_SCAN_SQL) contentScans++
          return target.prepare(sql)
        }
      },
    })
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    contentScans = 0
    harness = await createTestHarness({
      db: countingDatabase(env.DB),
      env: { MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await env.DB.prepare('DELETE FROM media_objects').run()
    await env.DB.prepare('UPDATE users SET avatar_url = NULL').run()
    await bucket.delete(REFERENCED_KEY)
    contentScans = 0
  })

  it('repeated unused listings run one content scan', async () => {
    const reads: Response[] = []

    for (let read = 0; read < 4; read++) reads.push(await admin.get(UNUSED_FILES))

    expect(reads.map((response) => response.status)).toEqual([200, 200, 200, 200])
    expect(contentScans).toBe(1)
  })

  it('refuses to delete a file referenced after the unused listing was cached', async () => {
    // Regression guard: deletion scans fresh while reads use the 60 s cache.
    await bucket.put(REFERENCED_KEY, 'x')
    await trackMediaFile(env.DB, { key: REFERENCED_KEY, uploadedBy: CANONICAL_USERS.admin.id, sizeBytes: 1 })
    const cachedListing = await admin.get(UNUSED_FILES)
    const cachedBody = await cachedListing.json<MediaLibraryFilesResponse>()
    expect(cachedBody.items.map((item) => item.key)).toEqual([REFERENCED_KEY])
    await env.DB.prepare('UPDATE users SET avatar_url = ? WHERE id = ?')
      .bind(`http://localhost/api/media/${REFERENCED_KEY}`, CANONICAL_USERS.admin.id).run()

    const response = await admin.post(DELETE_FILES, { keys: [REFERENCED_KEY], confirmUsage: null })

    expect(response.status).toBe(409)
    const body = await response.json<{ error: string }>()
    expect(body.error).toBe(MEDIA_LIBRARY_ERRORS.FILE_IN_USE)
    const tracked = await env.DB.prepare('SELECT COUNT(*) AS total FROM media_objects WHERE key = ?').bind(REFERENCED_KEY).first<{ total: number }>()
    expect(tracked?.total).toBe(1)
    expect(await bucket.head(REFERENCED_KEY)).not.toBeNull()
  })
})
