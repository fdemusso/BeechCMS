// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import {
  CANONICAL_SEEDS,
  CANONICAL_USERS,
  createEntryWith,
  createTestHarness,
  localMediaUrl,
  trackMediaFile,
  type TestClient,
  type TestHarness,
} from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const GB = 1024 * 1024 * 1024
const COUNTER_BYTES = 1000
const TRACKED_KEYS = ['one.png', 'two.png', 'three.png']
const ORPHAN_ROUTE = '/api/settings/storage/orphans/delete'
const PRIVACY_MASTER_KEY = 'test-master-key-32-chars-long!!'
const OTHER_PRIVACY_MASTER_KEY = 'different-master-key-32-chars!!!'

interface StorageBody {
  totalBytes: number
  limitBytes: number
  fileCount: number
}

// The canonical set has no confidential file field, so the suite declares its own.
const vaultUnderTest = defineSeed({
  slug: 'storage_vault',
  label: 'Storage Vault',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'secret_file', label: 'Secret file', type: 'file', policies: { classification: 'confidential' } },
  ],
})

/** This suite configures no CDN, so nothing is probed. */
const NO_CDN_EXPOSURE = { state: 'unknown', reason: 'no-cdn', probedKey: null, cause: null, remediation: null }

describe('settings slice — storage meter (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  async function trackedCount(): Promise<number> {
    const row = await env.DB.prepare('SELECT COUNT(*) AS total FROM media_objects').first<{ total: number }>()
    return row?.total ?? 0
  }

  async function startHarness(extraEnv: Record<string, unknown> = {}, extraSeeds: typeof CANONICAL_SEEDS = []): Promise<void> {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [...CANONICAL_SEEDS, ...extraSeeds],
      env: { MEDIA_BUCKET: env.MEDIA_BUCKET, ...extraEnv },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  }

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM media_objects').run()
    await env.MEDIA_BUCKET.delete(TRACKED_KEYS)
    await env.DB.prepare("UPDATE system_stats SET value = ? WHERE id = 'total_storage_bytes'").bind(String(COUNTER_BYTES)).run()
    await startHarness()
    for (const key of TRACKED_KEYS) {
      await env.MEDIA_BUCKET.put(key, 'x')
      await trackMediaFile(env.DB, { key, uploadedBy: CANONICAL_USERS.admin.id })
    }
  })

  describe('GET /api/settings/storage', () => {
    it('answers exactly the meter and the media exposure, with no orphan field', async () => {
      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      // 10 GB: R2_FREE_ALLOWANCE_BYTES. toEqual proves no orphan field remains.
      expect(body).toEqual({ totalBytes: COUNTER_BYTES, limitBytes: 10 * GB, fileCount: TRACKED_KEYS.length, mediaExposure: NO_CDN_EXPOSURE })
    })

    it('answers 200 with the meter even when a confidential value cannot be decrypted', async () => {
      // Regression guard: the route used to scan usage, so an unreadable value broke the Settings page.
      await startHarness({ PRIVACY_MASTER_KEY }, [vaultUnderTest])
      await createEntryWith(admin, 'storage_vault', { title: 'Sealed', secret_file: localMediaUrl('one.png') })
      const adminWithOtherKey = await harness.asUser('admin', { env: { PRIVACY_MASTER_KEY: OTHER_PRIVACY_MASTER_KEY } })

      const response = await adminWithOtherKey.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.fileCount).toBe(TRACKED_KEYS.length)
    })

    it('ignores a legacy offset query and answers the same meter', async () => {
      const response = await admin.get('/api/settings/storage?offset=50')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body).toEqual({ totalBytes: COUNTER_BYTES, limitBytes: 10 * GB, fileCount: TRACKED_KEYS.length, mediaExposure: NO_CDN_EXPOSURE })
    })
  })

  describe('POST /api/settings/storage/orphans/delete', () => {
    it('the retired orphan delete answers 403 route_not_registered and deletes nothing', async () => {
      const response = await admin.post(ORPHAN_ROUTE, { keys: [TRACKED_KEYS[0]] })

      expect(response.status).toBe(403)
      const body = await response.json<{ error: string }>()
      expect(body.error).toBe('route_not_registered')
      expect(await trackedCount()).toBe(TRACKED_KEYS.length)
      expect(await env.MEDIA_BUCKET.head(TRACKED_KEYS[0])).not.toBeNull()
    })
  })
})
