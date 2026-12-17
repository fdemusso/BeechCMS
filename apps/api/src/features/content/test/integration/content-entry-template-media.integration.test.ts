// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. Entry purge cascades (single purge, bulk purge, retention sweep) against real
 * D1 and R2, and the rule that a file an entry template still references is never deleted with the entry.
 *
 * The retention sweep is acted on directly: it has no HTTP surface, the same as trash-retention.integration.test.ts.
 * Fixture: the canonical `posts` seed, whose `image` field (br_06) is a `file`.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { SystemIdGenerator } from '@beechcms/core'
import { CANONICAL_SEEDS, CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { D1ContentRepository } from '../../../../shared/db/repositories/content.repository.d1'
import { D1EntryTemplateRepository } from '../../../../shared/db/repositories/entry-template.repository.d1'
import { D1MediaRepository } from '../../../../shared/db/repositories/media.repository.d1'
import { D1SiteSettingsRepository } from '../../../../shared/db/repositories/site-settings.repository.d1'
import { D1MediaPurgeQueue } from '../../../../shared/db/repositories/media-purge-queue.repository.d1'
import { D1SystemStatsRepository } from '../../../../shared/db/repositories/system-stats.repository.d1'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { R2DeletionLedger } from '../../../../shared/storage/deletion-ledger'
import { R2BucketAdapter } from '../../../../shared/storage/r2-bucket'
import { runRetentionSweep } from '../../jobs/retention-sweep'

const SECONDS_PER_DAY = 86_400
const HELD_KEY = 'template-held.png'
const OWN_KEY = 'entry-own.png'
const SIZE_BYTES = 10
const STARTING_COUNTER = 1000

const postsSeed = CANONICAL_SEEDS.find(seed => seed.slug === 'posts')!

describe('content slice — entry template media (real D1 and R2)', () => {
  let harness: TestHarness
  let admin: TestClient

  // Local copy of settings-storage.integration.test.ts `trackMedia`: moving it to a shared helper would edit
  // two existing suites.
  async function trackMedia(key: string, sizeBytes: number): Promise<void> {
    await env.MEDIA_BUCKET.put(key, 'x'.repeat(sizeBytes))
    await harness.db.prepare(
      'INSERT INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(key, key, 'image/png', sizeBytes, CANONICAL_USERS.admin.id, 100).run()
  }

  async function createTemplate(key: string): Promise<string> {
    const response = await admin.post('/api/content/posts/entry-templates', {
      name: `Template ${key}`,
      values: { image: `http://localhost/api/media/${key}` },
    })
    if (response.status !== 201) throw new Error(`template create returned ${response.status}: ${await response.text()}`)
    return (await response.json<{ id: string }>()).id
  }

  async function createTrashedEntry(title: string, key: string): Promise<string> {
    const created = await admin.post('/api/content/posts', { title, image: `http://localhost/api/media/${key}` })
    if (created.status !== 201) throw new Error(`entry create returned ${created.status}: ${await created.text()}`)
    const { id } = await created.json<{ id: string }>()
    const trashed = await admin.delete(`/api/content/posts/${id}`)
    if (trashed.status !== 200) throw new Error(`entry trash returned ${trashed.status}: ${await trashed.text()}`)
    return id
  }

  async function countTracked(key: string): Promise<number> {
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM media_objects WHERE key = ?').bind(key).first<{ n: number }>()
    return row?.n ?? 0
  }

  async function storageCounter(): Promise<number> {
    const row = await harness.db.prepare("SELECT value FROM system_stats WHERE id = 'total_storage_bytes'").first<{ value: string }>()
    return Number(row?.value)
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { MEDIA_BUCKET: env.MEDIA_BUCKET },
      createApp: authProviders => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await harness.db.prepare('DELETE FROM media_objects').run()
    await harness.db.prepare('DELETE FROM site_settings').run()
    await env.MEDIA_BUCKET.delete([HELD_KEY, OWN_KEY])
    await harness.db.prepare("UPDATE system_stats SET value = ? WHERE id = 'total_storage_bytes'").bind(String(STARTING_COUNTER)).run()
  })

  it('purging a trashed entry keeps a file an entry template still references', async () => {
    await trackMedia(HELD_KEY, SIZE_BYTES)
    await createTemplate(HELD_KEY)
    const id = await createTrashedEntry('Templated', HELD_KEY)

    const response = await admin.delete(`/api/content/posts/${id}?purge=true`)

    expect(response.status).toBe(200)
    expect(await env.MEDIA_BUCKET.head(HELD_KEY)).not.toBeNull()
    expect(await countTracked(HELD_KEY)).toBe(1)
    expect(await storageCounter()).toBe(STARTING_COUNTER)
  })

  it('purging a trashed entry deletes its file when no entry template references it', async () => {
    await trackMedia(OWN_KEY, SIZE_BYTES)
    const id = await createTrashedEntry('Plain', OWN_KEY)

    const response = await admin.delete(`/api/content/posts/${id}?purge=true`)

    expect(response.status).toBe(200)
    expect(await env.MEDIA_BUCKET.head(OWN_KEY)).toBeNull()
    expect(await countTracked(OWN_KEY)).toBe(0)
    expect(await storageCounter()).toBe(STARTING_COUNTER - SIZE_BYTES)
  })

  it('purging after the template was deleted deletes the file', async () => {
    await trackMedia(HELD_KEY, SIZE_BYTES)
    const templateId = await createTemplate(HELD_KEY)
    const id = await createTrashedEntry('Orphaned', HELD_KEY)
    const removed = await admin.delete(`/api/content/posts/entry-templates/${templateId}`)
    if (removed.status >= 300) throw new Error(`template delete returned ${removed.status}: ${await removed.text()}`)

    const response = await admin.delete(`/api/content/posts/${id}?purge=true`)

    expect(response.status).toBe(200)
    expect(await env.MEDIA_BUCKET.head(HELD_KEY)).toBeNull()
    expect(await countTracked(HELD_KEY)).toBe(0)
    expect(await storageCounter()).toBe(STARTING_COUNTER - SIZE_BYTES)
  })

  it('bulk-purge keeps the template-held file and deletes the other file of the batch', async () => {
    await trackMedia(HELD_KEY, SIZE_BYTES)
    await trackMedia(OWN_KEY, SIZE_BYTES)
    await createTemplate(HELD_KEY)
    const heldId = await createTrashedEntry('Templated', HELD_KEY)
    const ownId = await createTrashedEntry('Plain', OWN_KEY)

    const response = await admin.post('/api/content/posts/trash/bulk-purge', { ids: [heldId, ownId] })

    expect(response.status).toBe(200)
    const body = await response.json<{ succeeded: string[] }>()
    expect([...body.succeeded].sort()).toEqual([heldId, ownId].sort())
    expect(await env.MEDIA_BUCKET.head(HELD_KEY)).not.toBeNull()
    expect(await countTracked(HELD_KEY)).toBe(1)
    expect(await env.MEDIA_BUCKET.head(OWN_KEY)).toBeNull()
    expect(await countTracked(OWN_KEY)).toBe(0)
    expect(await storageCounter()).toBe(STARTING_COUNTER - SIZE_BYTES)
  })

  it('the retention sweep keeps a template-held file of the entry it purges', async () => {
    await trackMedia(HELD_KEY, SIZE_BYTES)
    await createTemplate(HELD_KEY)
    const id = await createTrashedEntry('Expired', HELD_KEY)
    const bucket = new R2BucketAdapter(env.MEDIA_BUCKET, '')

    // 15 days: the default retention is 14, and advancing the harness clock would expire the fake auth tokens.
    const result = await runRetentionSweep(
      {
        repository: new D1ContentRepository(env.DB, undefined, undefined, undefined, new R2DeletionLedger(bucket), harness.clock),
        siteSettingsRepository: new D1SiteSettingsRepository(env.DB),
        seeds: [postsSeed],
        entryTemplateRepository: new D1EntryTemplateRepository(env.DB, SystemIdGenerator, harness.clock),
        media: {
          var: {
            bucket,
            mediaRepository: new D1MediaRepository(env.DB),
            systemStatsRepository: new D1SystemStatsRepository(env.DB),
            mediaPurgeQueue: new D1MediaPurgeQueue(env.DB, harness.clock),
          },
        },
      },
      harness.clock.nowSeconds() + 15 * SECONDS_PER_DAY,
    )

    expect(result.purged).toEqual([{ seedSlug: 'posts', id }])
    expect(await env.MEDIA_BUCKET.head(HELD_KEY)).not.toBeNull()
    expect(await countTracked(HELD_KEY)).toBe(1)
    expect(await storageCounter()).toBe(STARTING_COUNTER)
  })
})
