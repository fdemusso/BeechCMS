// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Upload slice — media permissions, integration tier.
 * Real D1 and real R2 (Miniflare): every media route is gated by its own global-only `media:*`
 * permission, and a delete is further limited to the uploader unless the caller holds `media:delete_any`.
 * The 200 path of GET /api/upload/download-url needs S3 credentials, so it is covered in the forks tier by
 * test/flow/flow-media-assets.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
const FILE_KEY = 'media-permissions-file.png'
const OTHER_FILE_KEY = 'media-permissions-other.png'
const CONTENT_PERMISSIONS = ['content:read', 'content:create', 'content:update', 'content:delete'] as const

describe('upload slice — media permissions (real D1 + R2)', () => {
  let harness: TestHarness
  let editor: TestClient
  let roleCounter = 0

  /** Gives the canonical editor a custom role holding exactly `permissions` at `scope`. */
  async function grantEditor(permissions: readonly string[], scope = '*'): Promise<void> {
    roleCounter += 1
    const roleId = `media-perm-role-${roleCounter}`
    await env.DB.prepare('INSERT INTO roles (id, name) VALUES (?, ?)').bind(roleId, `Media test ${roleCounter}`).run()
    for (const permission of permissions) {
      await env.DB.prepare('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)').bind(roleId, permission).run()
    }
    await env.DB
      .prepare('INSERT INTO user_role_assignments (id, user_id, role_id, scope) VALUES (?, ?, ?, ?)')
      .bind(`media-perm-ura-${roleCounter}`, CANONICAL_USERS.editor.id, roleId, scope)
      .run()
  }

  async function trackFile(key: string, uploadedBy: string): Promise<void> {
    await bucket.put(key, new Uint8Array(16).fill(1))
    await env.DB
      .prepare('INSERT INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(key, key, 'image/png', 16, uploadedBy, 100)
      .run()
  }

  const trackedRows = async (key: string) =>
    (await env.DB.prepare('SELECT COUNT(*) AS total FROM media_objects WHERE key = ?').bind(key).first<{ total: number }>())?.total

  const allTrackedRows = async () =>
    (await env.DB.prepare('SELECT COUNT(*) AS total FROM media_objects').first<{ total: number }>())?.total

  const multipartUpload = () => {
    const form = new FormData()
    form.set('file', new File([new Uint8Array(16).fill(1)], 'permitted.png', { type: 'image/png' }))
    return { method: 'POST', body: form }
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // Custom roles (and their assignments, via FK cascade) outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    await bucket.delete([FILE_KEY, OTHER_FILE_KEY])
    harness = await createTestHarness({
      db: env.DB,
      env: { ENV: 'development', MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    editor = await harness.asUser('editor')
  })

  it('refuses every media route to a holder of all content permissions without any media permission', async () => {
    await grantEditor(CONTENT_PERMISSIONS)
    await trackFile(FILE_KEY, CANONICAL_USERS.editor.id)
    const attempts = [
      () => editor.request('/api/upload', multipartUpload()),
      () => editor.get(`/api/upload/download-url/${FILE_KEY}`),
      () => editor.delete(`/api/upload/${FILE_KEY}`),
      () => editor.get('/api/content/stats/media-library'),
      () => editor.get('/api/content/stats/unused-media'),
      () => editor.post('/api/settings/storage/orphans/delete', { keys: [FILE_KEY] }),
    ]

    const refusals: Array<{ status: number; error: string }> = []
    for (const attempt of attempts) {
      const response = await attempt()
      refusals.push({ status: response.status, error: (await response.json<{ error: string }>()).error })
    }

    expect(refusals).toEqual(attempts.map(() => ({ status: 403, error: 'forbidden' })))
    expect(await trackedRows(FILE_KEY)).toBe(1)
    expect(await bucket.head(FILE_KEY)).not.toBeNull()
  })

  it('lets a media:read@* holder read the media library and the unused list but not upload', async () => {
    await grantEditor(['media:read'])

    const library = await editor.get('/api/content/stats/media-library')
    const unused = await editor.get('/api/content/stats/unused-media')
    const upload = await editor.request('/api/upload', multipartUpload())

    expect(library.status).toBe(200)
    expect(unused.status).toBe(200)
    expect(upload.status).toBe(403)
    expect((await upload.json<{ error: string }>()).error).toBe('forbidden')
    expect(await allTrackedRows()).toBe(0)
  })

  it('lets a media:upload@* holder upload and refuses the media library', async () => {
    await grantEditor(['media:upload'])

    const upload = await editor.request('/api/upload', multipartUpload())
    const library = await editor.get('/api/content/stats/media-library')

    expect(upload.status).toBe(200)
    expect(library.status).toBe(403)
    expect((await library.json<{ error: string }>()).error).toBe('forbidden')
    const row = await env.DB.prepare('SELECT uploaded_by FROM media_objects').first<{ uploaded_by: string }>()
    expect(row?.uploaded_by).toBe(CANONICAL_USERS.editor.id)
  })

  it('lets a media:delete@* holder delete their own upload', async () => {
    await grantEditor(['media:delete'])
    await trackFile(FILE_KEY, CANONICAL_USERS.editor.id)

    const response = await editor.delete(`/api/upload/${FILE_KEY}`)

    expect(response.status).toBe(200)
    expect(await trackedRows(FILE_KEY)).toBe(0)
    expect(await bucket.head(FILE_KEY)).toBeNull()
  })

  it('refuses a media:delete@* holder a file another user uploaded', async () => {
    await grantEditor(['media:delete'])
    await trackFile(OTHER_FILE_KEY, CANONICAL_USERS.admin.id)

    const response = await editor.delete(`/api/upload/${OTHER_FILE_KEY}`)

    expect(response.status).toBe(403)
    expect((await response.json<{ error: string }>()).error).toBe('Forbidden')
    expect(await trackedRows(OTHER_FILE_KEY)).toBe(1)
    expect(await bucket.head(OTHER_FILE_KEY)).not.toBeNull()
  })

  it('lets a holder of only media:delete_any@* delete a file another user uploaded', async () => {
    await grantEditor(['media:delete_any'])
    await trackFile(OTHER_FILE_KEY, CANONICAL_USERS.admin.id)

    const response = await editor.delete(`/api/upload/${OTHER_FILE_KEY}`)

    expect(response.status).toBe(200)
    expect(await trackedRows(OTHER_FILE_KEY)).toBe(0)
    expect(await bucket.head(OTHER_FILE_KEY)).toBeNull()
  })

  it('refuses the media library to media:read granted on the posts seed only', async () => {
    // The scope must exist in the D1 `seeds` table; the canonical harness provisions `posts`.
    await grantEditor(['media:read'], 'posts')

    const response = await editor.get('/api/content/stats/media-library')

    expect(response.status).toBe(403)
    expect((await response.json<{ error: string }>()).error).toBe('forbidden')
  })
})
