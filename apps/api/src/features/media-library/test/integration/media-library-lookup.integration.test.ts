// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media library slice — bulk lookup of files by key, integration tier.
 * Real D1 and R2 (Miniflare). Files are tracked with direct SQL, as in the files suite.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type MediaFilesLookupResponse } from '@beechcms/core'
import {
  CANONICAL_SEEDS,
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
const LOOKUP = '/api/media-library/files/lookup'
const DELETE_FILES = '/api/media-library/files/delete'
const PRIVACY_MASTER_KEY = 'test-master-key-32-chars-long!!'
const OTHER_PRIVACY_MASTER_KEY = 'different-master-key-32-chars!!!'

interface ErrorBody { error: string; field?: string }

// The canonical set has no confidential file field, so the scan-failure case declares its own seed.
const vaultUnderTest = defineSeed({
  slug: 'lookup_vault',
  label: 'Lookup Vault',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'secret_file', label: 'Secret file', type: 'file', policies: { classification: 'confidential' } },
  ],
})

describe('media-library slice — lookup (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let editor: TestClient

  async function startHarness(extraEnv: Record<string, unknown> = {}, extraSeeds: typeof CANONICAL_SEEDS = []): Promise<void> {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [...CANONICAL_SEEDS, ...extraSeeds],
      env: { ENV: 'development', MEDIA_BUCKET: bucket, ...extraEnv },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    editor = await harness.asUser('editor')
  }

  beforeEach(async () => {
    // Custom roles outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    await startHarness()
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:read'])
  })

  describe('POST /api/media-library/files/lookup', () => {
    it('returns the tracked files in request order with url and folderPath, and the untracked keys in missingKeys', async () => {
      const folderResponse = await admin.post('/api/media-library/folders', { name: 'Brand' })
      const { id: folderId } = await folderResponse.json<{ id: string }>()
      await trackMediaFile(env.DB, { key: 'a.png' })
      await trackMediaFile(env.DB, { key: 'b.png', folderId })

      const response = await editor.post(LOOKUP, { keys: ['b.png', 'ghost.png', 'a.png', 'other-ghost.png'] })

      expect(response.status).toBe(200)
      const body = await response.json<MediaFilesLookupResponse>()
      expect(body.files.map((file) => file.key)).toEqual(['b.png', 'a.png'])
      expect(body.files[0].url).toContain('/api/media/b.png')
      expect(body.files[0].folderPath).toEqual([{ id: folderId, name: 'Brand' }])
      expect(body.files[1].folderPath).toEqual([])
      expect(body.missingKeys).toEqual(['ghost.png', 'other-ghost.png'])
    })

    it('reports a file deleted through the library as missing', async () => {
      await bucket.put('gone.png', new Uint8Array(10).fill(1))
      await trackMediaFile(env.DB, { key: 'gone.png', sizeBytes: 10 })
      const deletion = await admin.post(DELETE_FILES, { keys: ['gone.png'] })

      const response = await editor.post(LOOKUP, { keys: ['gone.png'] })

      expect(deletion.status).toBe(200)
      expect(response.status).toBe(200)
      expect(await response.json<MediaFilesLookupResponse>()).toEqual({ files: [], missingKeys: ['gone.png'] })
    })

    it('answers 200 with usageCount null when the usage scan fails', async () => {
      // A confidential value written under one privacy key and read under another makes the scan reject.
      await startHarness({ PRIVACY_MASTER_KEY }, [vaultUnderTest])
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:read'])
      await trackMediaFile(env.DB, { key: 'vault.png' })
      await createEntryWith(admin, 'lookup_vault', { title: 'Sealed', secret_file: localMediaUrl('vault.png') })
      const editorWithOtherKey = await harness.asUser('editor', { env: { PRIVACY_MASTER_KEY: OTHER_PRIVACY_MASTER_KEY } })

      const response = await editorWithOtherKey.post(LOOKUP, { keys: ['vault.png'] })

      expect(response.status).toBe(200)
      const body = await response.json<MediaFilesLookupResponse>()
      expect(body.files.map((file) => file.usageCount)).toEqual([null])
      expect(body.missingKeys).toEqual([])
    })

    it('answers 400 media_invalid_request for an empty or over-limit key list', async () => {
      const overLimit = Array.from({ length: 51 }, (_, index) => `k${index}.png`)

      const empty = await editor.post(LOOKUP, { keys: [] })
      const tooMany = await editor.post(LOOKUP, { keys: overLimit })

      expect([empty.status, tooMany.status]).toEqual([400, 400])
      expect(await empty.json<ErrorBody>()).toEqual({ error: 'media_invalid_request', field: 'keys' })
      expect(await tooMany.json<ErrorBody>()).toEqual({ error: 'media_invalid_request', field: 'keys' })
    })

    it('answers 403 to a role without media:read and 200 to a media:read-only role', async () => {
      await trackMediaFile(env.DB, { key: 'a.png' })
      const readOnly = await editor.post(LOOKUP, { keys: ['a.png'] })
      await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:organize'])

      const withoutRead = await editor.post(LOOKUP, { keys: ['a.png'] })

      expect(readOnly.status).toBe(200)
      expect(withoutRead.status).toBe(403)
      expect((await withoutRead.json<ErrorBody>()).error).toBe('forbidden')
    })
  })
})
