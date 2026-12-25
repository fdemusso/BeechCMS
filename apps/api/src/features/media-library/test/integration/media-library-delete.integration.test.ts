// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media library slice — file deletion, integration tier.
 * Real D1 and R2 (Miniflare). A partial storage failure needs a failing bucket, which this tier cannot fake;
 * it is covered by `deleteMediaObjects` in shared/storage/upload.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import {
  MEDIA_USAGE_TOKEN_PATTERN,
  type MediaFilesDeleteResponse,
  type MediaFilesInUseResponse,
} from '@beechcms/core'
import {
  CANONICAL_USERS,
  createEntryWith,
  createTestHarness,
  grantCustomRole,
  localMediaUrl,
  setAvatar,
  trackMediaFile,
  type TestClient,
  type TestHarness,
} from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
const DELETE_FILES = '/api/media-library/files/delete'
const STARTING_COUNTER = 1000
const SIZE_BYTES = 10
const EDITOR_ID = CANONICAL_USERS.editor.id
const ADMIN_ID = CANONICAL_USERS.admin.id

interface ErrorBody { error: string; field?: string; keys?: string[] }
interface ActivityRow { action: string; details: string }

describe('media-library slice — delete (real D1 + R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  let editor: TestClient

  async function trackFile(key: string, uploadedBy: string = EDITOR_ID): Promise<void> {
    await bucket.put(key, new Uint8Array(SIZE_BYTES).fill(1))
    await trackMediaFile(env.DB, { key, uploadedBy, sizeBytes: SIZE_BYTES })
  }

  const trackedRows = async (key: string) =>
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM media_objects WHERE key = ?').bind(key).first<{ n: number }>())?.n

  const storageCounter = async () => {
    const row = await env.DB.prepare("SELECT value FROM system_stats WHERE id = 'total_storage_bytes'").first<{ value: string }>()
    return Number(row?.value)
  }

  const activityRows = async (entityId: string, action: string) =>
    (await env.DB.prepare('SELECT action, details FROM activity_logs WHERE entity_id = ? AND action = ?').bind(entityId, action).all<ActivityRow>()).results

  async function refusalFor(keys: string[]): Promise<MediaFilesInUseResponse> {
    const refusal = await editor.post(DELETE_FILES, { keys })
    if (refusal.status !== 409) throw new Error(`expected a 409 refusal, got ${refusal.status}: ${await refusal.text()}`)
    return refusal.json<MediaFilesInUseResponse>()
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // Custom roles (and their assignments, via FK cascade) outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    await env.DB.prepare('DELETE FROM entry_templates').run()
    await env.DB.prepare('UPDATE users SET avatar_url = NULL').run()
    harness = await createTestHarness({
      db: env.DB,
      env: { ENV: 'development', MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await env.DB.prepare("UPDATE system_stats SET value = ? WHERE id = 'total_storage_bytes'").bind(String(STARTING_COUNTER)).run()
    admin = await harness.asUser('admin')
    editor = await harness.asUser('editor')
  })

  describe('POST /api/media-library/files/delete', () => {
    it('deletes an own unused file, decrements the counter and logs one delete row with forced false', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      await trackFile('own.png')

      const response = await editor.post(DELETE_FILES, { keys: ['own.png'] })

      expect(response.status).toBe(200)
      const body = await response.json<MediaFilesDeleteResponse>()
      expect(body).toMatchObject({ deleted: ['own.png'], failed: [], totalBytes: STARTING_COUNTER - SIZE_BYTES, fileCount: 0 })
      expect(await trackedRows('own.png')).toBe(0)
      expect(await bucket.head('own.png')).toBeNull()
      expect(await storageCounter()).toBe(STARTING_COUNTER - SIZE_BYTES)
      const rows = await activityRows('own.png', 'delete')
      expect(rows).toHaveLength(1)
      expect(JSON.parse(rows[0].details)).toMatchObject({ forced: false, size: SIZE_BYTES })
    })

    it('deletes three unused files in one request and logs a single bulk purge row', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      const keys = ['a.png', 'b.png', 'c.png']
      for (const key of keys) await trackFile(key)

      const response = await editor.post(DELETE_FILES, { keys })

      expect(response.status).toBe(200)
      expect((await response.json<MediaFilesDeleteResponse>()).deleted.sort()).toEqual(keys)
      expect(await storageCounter()).toBe(STARTING_COUNTER - 3 * SIZE_BYTES)
      const rows = await activityRows('bulk', 'purge')
      expect(rows).toHaveLength(1)
      expect(JSON.parse(rows[0].details)).toMatchObject({ op: 'bulk_delete', count: 3, forced: 0 })
    })

    it('refuses a selection holding an untracked key with 404 naming it and deletes nothing', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      await trackFile('real.png')

      const response = await editor.post(DELETE_FILES, { keys: ['real.png', 'ghost.png'] })

      expect(response.status).toBe(404)
      expect(await response.json<ErrorBody>()).toEqual({ error: 'media_file_not_found', keys: ['ghost.png'] })
      expect(await trackedRows('real.png')).toBe(1)
      expect(await bucket.head('real.png')).not.toBeNull()
      expect(await storageCounter()).toBe(STARTING_COUNTER)
    })

    it('refuses a media:delete holder selecting a foreign file with 403 and keeps their own file', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      await trackFile('mine.png', EDITOR_ID)
      await trackFile('foreign.png', ADMIN_ID)

      const response = await editor.post(DELETE_FILES, { keys: ['mine.png', 'foreign.png'] })

      expect(response.status).toBe(403)
      expect(await response.json<ErrorBody>()).toEqual({ error: 'media_delete_forbidden', keys: ['foreign.png'] })
      expect(await trackedRows('mine.png')).toBe(1)
      expect(await trackedRows('foreign.png')).toBe(1)
      expect(await storageCounter()).toBe(STARTING_COUNTER)
    })

    it('lets a holder of only media:delete_any delete a file another user uploaded', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete_any'])
      await trackFile('foreign.png', ADMIN_ID)

      const response = await editor.post(DELETE_FILES, { keys: ['foreign.png'] })

      expect(response.status).toBe(200)
      expect((await response.json<MediaFilesDeleteResponse>()).deleted).toEqual(['foreign.png'])
      expect(await trackedRows('foreign.png')).toBe(0)
    })

    it('refuses a file in use with 409, a report naming the entry and a usage token, deleting nothing', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete', 'content:read'])
      await trackFile('used.png')
      const entryId = await createEntryWith(admin, 'posts', { title: 'Holder', image: localMediaUrl('used.png') })

      const response = await editor.post(DELETE_FILES, { keys: ['used.png'] })

      expect(response.status).toBe(409)
      const body = await response.json<MediaFilesInUseResponse>()
      expect(body.error).toBe('media_file_in_use')
      expect(body.usageToken).toMatch(MEDIA_USAGE_TOKEN_PATTERN)
      expect(body.files).toHaveLength(1)
      expect(body.files[0].sources).toMatchObject([{ kind: 'entry', entryId, title: 'Holder' }])
      expect(await trackedRows('used.png')).toBe(1)
      expect(await bucket.head('used.png')).not.toBeNull()
      expect(await storageCounter()).toBe(STARTING_COUNTER)
    })

    it('refuses a file held only by a group field with 409 naming the group, deleting nothing', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete', 'content:read'])
      await trackFile('in-group.png')
      const entryId = await createEntryWith(admin, 'posts', { title: 'Holder', cover: { image: localMediaUrl('in-group.png'), alt: 'Alt' } })

      const response = await editor.post(DELETE_FILES, { keys: ['in-group.png'] })

      expect(response.status).toBe(409)
      const body = await response.json<MediaFilesInUseResponse>()
      expect(body.files[0].sources).toMatchObject([{ kind: 'entry', entryId, fields: [{ alias: 'cover', label: 'Cover' }] }])
      expect(await trackedRows('in-group.png')).toBe(1)
      expect(await bucket.head('in-group.png')).not.toBeNull()
    })

    it('deletes a file in use when confirmed with the refusal token, logs forced true and leaves the entry URL dangling', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      await trackFile('used.png')
      const entryId = await createEntryWith(admin, 'posts', { title: 'Holder', image: localMediaUrl('used.png') })
      const { usageToken } = await refusalFor(['used.png'])

      const response = await editor.post(DELETE_FILES, { keys: ['used.png'], confirmUsage: usageToken })

      expect(response.status).toBe(200)
      expect((await response.json<MediaFilesDeleteResponse>()).deleted).toEqual(['used.png'])
      expect(await trackedRows('used.png')).toBe(0)
      expect(await bucket.head('used.png')).toBeNull()
      const rows = await activityRows('used.png', 'delete')
      expect(JSON.parse(rows[0].details)).toMatchObject({ forced: true })
      const entryResponse = await admin.get(`/api/content/posts/${entryId}`)
      expect(entryResponse.status).toBe(200)
      expect(await entryResponse.text()).toContain(localMediaUrl('used.png'))
    })

    it('turns a confirmation into a new 409 when a reference was added after the refusal', async () => {
      // Regression guard: the token acknowledges one exact usage. Without it, a stale confirmation would
      // delete a file that gained a user since the person last looked.
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete', 'content:read'])
      await trackFile('used.png')
      await createEntryWith(admin, 'posts', { title: 'First holder', image: localMediaUrl('used.png') })
      const { usageToken: staleToken } = await refusalFor(['used.png'])
      await createEntryWith(admin, 'posts', { title: 'Second holder', image: localMediaUrl('used.png') })

      const response = await editor.post(DELETE_FILES, { keys: ['used.png'], confirmUsage: staleToken })

      expect(response.status).toBe(409)
      const body = await response.json<MediaFilesInUseResponse>()
      expect(body.files[0].sources).toHaveLength(2)
      expect(body.usageToken).not.toBe(staleToken)
      expect(await trackedRows('used.png')).toBe(1)
      expect(await bucket.head('used.png')).not.toBeNull()
    })

    it('still deletes a file whose acknowledged usage has since disappeared', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      await trackFile('avatar.png')
      await setAvatar(admin, 'avatar.png')
      const { usageToken } = await refusalFor(['avatar.png'])
      await admin.put('/api/settings/avatar', { avatarUrl: null })

      const response = await editor.post(DELETE_FILES, { keys: ['avatar.png'], confirmUsage: usageToken })

      expect(response.status).toBe(200)
      expect((await response.json<MediaFilesDeleteResponse>()).deleted).toEqual(['avatar.png'])
      expect(await trackedRows('avatar.png')).toBe(0)
    })

    it('refuses a well-formed token that does not match the current usage with 409', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      await trackFile('used.png')
      await createEntryWith(admin, 'posts', { title: 'Holder', image: localMediaUrl('used.png') })

      const response = await editor.post(DELETE_FILES, { keys: ['used.png'], confirmUsage: 'a'.repeat(64) })

      expect(response.status).toBe(409)
      expect((await response.json<MediaFilesInUseResponse>()).error).toBe('media_file_in_use')
      expect(await trackedRows('used.png')).toBe(1)
    })

    it('untracks and reports as deleted a file whose R2 object is already gone, decrementing the counter', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      await trackFile('gone.png')
      await bucket.delete('gone.png')

      const response = await editor.post(DELETE_FILES, { keys: ['gone.png'] })

      expect(response.status).toBe(200)
      expect((await response.json<MediaFilesDeleteResponse>()).deleted).toEqual(['gone.png'])
      expect(await trackedRows('gone.png')).toBe(0)
      expect(await storageCounter()).toBe(STARTING_COUNTER - SIZE_BYTES)
    })

    it('refuses an invalid body with 400 media_invalid_request naming the field and changes nothing', async () => {
      await grantCustomRole(env.DB, EDITOR_ID, ['media:delete'])
      await trackFile('keep.png')
      const bodies = [
        { body: { keys: [] }, field: 'keys' },
        { body: { keys: Array.from({ length: 51 }, (_, index) => `k${index}.png`) }, field: 'keys' },
        { body: { keys: ['keep.png', 'keep.png'] }, field: 'keys' },
        { body: { keys: ['keep.png'], confirmUsage: 'not-a-token' }, field: 'confirmUsage' },
      ]

      const refusals: Array<{ status: number; error: string; field?: string }> = []
      for (const { body } of bodies) {
        const response = await editor.post(DELETE_FILES, body)
        const parsed = await response.json<ErrorBody>()
        refusals.push({ status: response.status, error: parsed.error, field: parsed.field })
      }

      expect(refusals).toEqual(bodies.map(({ field }) => ({ status: 400, error: 'media_invalid_request', field })))
      expect(await trackedRows('keep.png')).toBe(1)
      expect(await bucket.head('keep.png')).not.toBeNull()
      expect(await storageCounter()).toBe(STARTING_COUNTER)
    })
  })
})
