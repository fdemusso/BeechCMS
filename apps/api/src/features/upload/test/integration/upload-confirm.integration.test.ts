// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Upload slice — direct-upload confirmation, integration tier.
 * Real D1 and real R2 (Miniflare): the confirm route must register an object and count its bytes
 * exactly once, however many confirmations race for the same key.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

// PNG signature followed by filler: passes the byte-level check for a declared image/png.
const OBJECT_BYTES = Uint8Array.from({ length: 100 }, (_, i) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][i] ?? 7)
const HTML_BYTES = new TextEncoder().encode('<html><script>alert(1)</script></html>')
const OBJECT_KEY = '1700000000000-abc123-photo.png'

describe('upload slice — confirm integration (real D1 + R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await env.DB.prepare("UPDATE system_stats SET value = '0' WHERE id = 'total_storage_bytes'").run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    await bucket.put(OBJECT_KEY, OBJECT_BYTES, { httpMetadata: { contentType: 'image/png' } })
  })

  const confirm = () => admin.request('/api/upload/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: OBJECT_KEY }),
  })

  const storageBytes = async () =>
    Number((await env.DB.prepare("SELECT value FROM system_stats WHERE id = 'total_storage_bytes'").first<{ value: string }>())?.value)

  const mediaRows = async () =>
    (await env.DB.prepare('SELECT COUNT(*) AS total FROM media_objects WHERE key = ?').bind(OBJECT_KEY).first<{ total: number }>())?.total

  describe('POST /api/upload/confirm', () => {
    it('registers the object once and counts its bytes once', async () => {
      const response = await confirm()

      expect(response.status).toBe(200)
      expect(await mediaRows()).toBe(1)
      expect(await storageBytes()).toBe(OBJECT_BYTES.byteLength)
    })

    it('repeated sequential confirmations leave storage counted once', async () => {
      await confirm()
      const second = await confirm()

      expect(second.status).toBe(200)
      expect(await storageBytes()).toBe(OBJECT_BYTES.byteLength)
    })

    it('concurrent confirmations all succeed and count the bytes exactly once', async () => {
      const responses = await Promise.all([confirm(), confirm(), confirm()])

      expect(responses.map((r) => r.status)).toEqual([200, 200, 200])
      expect(await mediaRows()).toBe(1)
      expect(await storageBytes()).toBe(OBJECT_BYTES.byteLength)
    })

    it('rejects a disallowed stored Content-Type and deletes the untracked object', async () => {
      await bucket.put(OBJECT_KEY, OBJECT_BYTES, { httpMetadata: { contentType: 'text/html' } })

      const response = await confirm()

      expect(response.status).toBe(400)
      expect(await bucket.head(OBJECT_KEY)).toBeNull()
      expect(await mediaRows()).toBe(0)
      expect(await storageBytes()).toBe(0)
    })

    it('rejects an object whose bytes do not match the stored Content-Type and deletes it', async () => {
      await bucket.put(OBJECT_KEY, HTML_BYTES, { httpMetadata: { contentType: 'image/png' } })

      const response = await confirm()

      expect(response.status).toBe(400)
      expect(await bucket.head(OBJECT_KEY)).toBeNull()
      expect(await mediaRows()).toBe(0)
      expect(await storageBytes()).toBe(0)
    })

    it('rejects an oversized stored object and deletes it', async () => {
      const limited = await createTestHarness({
        db: env.DB,
        env: { MEDIA_BUCKET: bucket, MAX_UPLOAD_BYTES: String(OBJECT_BYTES.byteLength - 1) },
        createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
      })
      const limitedAdmin = await limited.asUser('admin')

      const response = await limitedAdmin.request('/api/upload/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: OBJECT_KEY }),
      })

      expect(response.status).toBe(400)
      expect(await bucket.head(OBJECT_KEY)).toBeNull()
      expect(await mediaRows()).toBe(0)
    })

    describe('with a folder', () => {
      const confirmInto = (folderId: string) => admin.post('/api/upload/confirm', { key: OBJECT_KEY, folderId })

      const folderOf = async () =>
        (await env.DB.prepare('SELECT folder_id FROM media_objects WHERE key = ?').bind(OBJECT_KEY).first<{ folder_id: string | null }>())?.folder_id

      async function createFolder(): Promise<string> {
        const response = await admin.post('/api/media-library/folders', { name: 'Brand' })
        return (await response.json<{ id: string }>()).id
      }

      it('confirm with folderId registers the file in that folder and counts its bytes once', async () => {
        const folderId = await createFolder()

        const response = await confirmInto(folderId)

        expect(response.status).toBe(200)
        expect(await folderOf()).toBe(folderId)
        expect(await storageBytes()).toBe(OBJECT_BYTES.byteLength)
      })

      it('confirm with an unknown folderId answers 404 media_folder_not_found and keeps the object in the bucket', async () => {
        const response = await confirmInto('ghost')

        expect(response.status).toBe(404)
        expect((await response.json<{ error: string }>()).error).toBe('media_folder_not_found')
        expect(await mediaRows()).toBe(0)
        expect(await storageBytes()).toBe(0)
        expect(await bucket.head(OBJECT_KEY)).not.toBeNull()
      })

      it('re-confirming a registered key with another folderId answers 200 and leaves its folder unchanged', async () => {
        const firstFolderId = await createFolder()
        await confirmInto(firstFolderId)
        const otherFolderResponse = await admin.post('/api/media-library/folders', { name: 'Press' })
        const otherFolderId = (await otherFolderResponse.json<{ id: string }>()).id

        const response = await confirmInto(otherFolderId)

        expect(response.status).toBe(200)
        expect(await folderOf()).toBe(firstFolderId)
        expect(await storageBytes()).toBe(OBJECT_BYTES.byteLength)
      })
    })
  })
})
