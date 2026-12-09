// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { CANONICAL_SEEDS, CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

interface StorageBody {
  fileCount: number
  orphanTotal: number
  orphanBytes: number
  orphanOffset: number
  orphanLimit: number
  orphans: Array<{ key: string }>
}

const ORPHAN_KEY = 'reviewed-orphan.png'
const DRAFT_KEY = 'draft-only.png'
const AVATAR_KEY = 'avatar-user.png'
const RICHTEXT_KEY = 'richtext-img.png'
const TEMPLATE_KEY = 'template-cover.png'
const REPEATER_KEY = 'repeater-slide.png'
const ARCHIVED_KEY = 'archived-entry.png'
const CDN_KEY = 'cdn-form.png'
const VAULT_KEY = 'vault-file.png'
const CDN_URL = 'https://cdn.example.com/media'
const PRIVACY_MASTER_KEY = 'test-master-key-32-chars-long!!'
const MEDIA_DELETER_ROLE_ID = 'c7d8e9f0-1a2b-4c3d-8e4f-5a6b7c8d9e0f'

// The canonical set has no repeater or confidential file field, so the suite declares its own.
const galleryUnderTest = defineSeed({
  slug: 'storage_gallery',
  label: 'Storage Gallery',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    {
      id: 'br_02',
      alias: 'slides',
      label: 'Slides',
      type: 'repeater',
      fields: [{ id: 'br_03', alias: 'image_url', label: 'Image URL', type: 'text' }],
    },
  ],
})

const vaultUnderTest = defineSeed({
  slug: 'storage_vault',
  label: 'Storage Vault',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'secret_file', label: 'Secret file', type: 'file', policies: { classification: 'confidential' } },
  ],
})

const archiveUnderTest = defineSeed({
  slug: 'storage_archive',
  label: 'Storage Archive',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'image', label: 'Image', type: 'file' },
  ],
})

describe('settings slice — storage (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  async function trackMedia(key: string, sizeBytes: number, uploadedBy: string = CANONICAL_USERS.admin.id): Promise<void> {
    await env.MEDIA_BUCKET.put(key, 'x'.repeat(sizeBytes))
    await harness.db.prepare(
      'INSERT INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(key, key, 'image/png', sizeBytes, uploadedBy, 100).run()
  }

  async function referenceFromDraft(key: string): Promise<void> {
    const created = await admin.post('/api/content/posts', { title: 'Draft owner' })
    if (created.status !== 201) throw new Error(`content create returned ${created.status}: ${await created.text()}`)
    const { id } = await created.json<{ id: string }>()
    const draft = await admin.put(`/api/content/posts/${id}/draft`, { image: `http://localhost/api/media/${key}` })
    if (draft.status !== 200) throw new Error(`draft save returned ${draft.status}: ${await draft.text()}`)
  }

  async function referenceFromRichtextBody(key: string): Promise<void> {
    const created = await admin.post('/api/content/posts', {
      title: 'Richtext owner',
      body: `<p><img src="http://localhost/api/media/${key}"></p>`,
    })
    if (created.status !== 201) throw new Error(`content create returned ${created.status}: ${await created.text()}`)
  }

  async function referenceFromAvatar(key: string): Promise<void> {
    const avatar = await admin.put('/api/settings/avatar', { avatarUrl: `http://localhost/api/media/${key}` })
    if (avatar.status !== 200) throw new Error(`avatar save returned ${avatar.status}: ${await avatar.text()}`)
  }

  async function referenceFromEntryTemplate(key: string): Promise<void> {
    const template = await admin.post('/api/content/posts/entry-templates', {
      name: 'Cover template',
      values: { image: `http://localhost/api/media/${key}` },
    })
    if (template.status !== 201) throw new Error(`template create returned ${template.status}: ${await template.text()}`)
  }

  async function createEntryIn(seedSlug: string, fields: Record<string, unknown>): Promise<void> {
    const created = await admin.post(`/api/content/${seedSlug}`, { title: 'Holder', ...fields })
    if (created.status !== 201) throw new Error(`content create returned ${created.status}: ${await created.text()}`)
  }

  async function countTracked(keys: string[]): Promise<number> {
    const row = await harness.db.prepare(
      `SELECT COUNT(*) AS total FROM media_objects WHERE key IN (${keys.map(() => '?').join(', ')})`
    ).bind(...keys).first<{ total: number }>()
    return row?.total ?? 0
  }

  async function storageCounter(): Promise<number> {
    const row = await harness.db.prepare("SELECT value FROM system_stats WHERE id = 'total_storage_bytes'").first<{ value: string }>()
    return Number(row?.value)
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // Custom roles (and their assignments, via FK cascade) outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [...CANONICAL_SEEDS, galleryUnderTest, vaultUnderTest, archiveUnderTest],
      env: { MEDIA_BUCKET: env.MEDIA_BUCKET, MEDIA_CDN_URL: CDN_URL, PRIVACY_MASTER_KEY },
      createApp: authProviders => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await harness.db.prepare('DELETE FROM media_objects').run()
    await env.MEDIA_BUCKET.delete([ORPHAN_KEY, DRAFT_KEY, AVATAR_KEY, RICHTEXT_KEY, TEMPLATE_KEY, REPEATER_KEY, ARCHIVED_KEY, CDN_KEY, VAULT_KEY])
    await harness.db.prepare('UPDATE users SET avatar_url = NULL').run()
    await harness.db.prepare("UPDATE system_stats SET value = '1000' WHERE id = 'total_storage_bytes'").run()
    // The 51st upload lies beyond the old fixed 50-row scan.
    for (let index = 0; index < 51; index++) {
      await harness.db.prepare(
        'INSERT INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).bind(`media/file-${index}.png`, `file-${index}.png`, 'image/png', 10, CANONICAL_USERS.admin.id, index).run()
    }
  })

  describe('GET /api/settings/storage', () => {
    it('counts orphaned files beyond the first 50 tracked uploads', async () => {
      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.fileCount).toBe(51)
      expect(body.orphanTotal).toBe(51)
      expect(body.orphanBytes).toBe(510)
      expect(body.orphanOffset).toBe(0)
      expect(body.orphanLimit).toBe(50)
      expect(body.orphans).toHaveLength(50)
    })

    it('returns the older orphan on the next page', async () => {
      const response = await admin.get('/api/settings/storage?offset=50')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.orphanTotal).toBe(51)
      expect(body.orphans.map(file => file.key)).toEqual(['media/file-0.png'])
      const persisted = await harness.db.prepare('SELECT COUNT(*) AS total FROM media_objects').first<{ total: number }>()
      expect(persisted?.total).toBe(51)
    })

    it('finds an older orphan after more than one repository scan batch', async () => {
      await harness.db.batch(Array.from({ length: 150 }, (_, index) => {
        const fileIndex = index + 51
        return harness.db.prepare(
          'INSERT INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).bind(`media/file-${fileIndex}.png`, `file-${fileIndex}.png`, 'image/png', 10, CANONICAL_USERS.admin.id, fileIndex)
      }))

      const response = await admin.get('/api/settings/storage?offset=200')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.orphanTotal).toBe(201)
      expect(body.orphans.map(file => file.key)).toEqual(['media/file-0.png'])
      const persisted = await harness.db.prepare('SELECT COUNT(*) AS total FROM media_objects').first<{ total: number }>()
      expect(persisted?.total).toBe(201)
    })

    it('excludes a file referenced only by a post draft from the orphans', async () => {
      await trackMedia(DRAFT_KEY, 7)
      await referenceFromDraft(DRAFT_KEY)

      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      // A draft-only reference is still a reference: listing it would offer it for deletion.
      expect(body.orphanTotal).toBe(51)
      expect(body.orphans.map(file => file.key)).not.toContain(DRAFT_KEY)
    })

    it('rejects invalid pagination with a machine-readable error', async () => {
      const response = await admin.get('/api/settings/storage?offset=-1')

      expect(response.status).toBe(400)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('settings-storage-invalid-pagination')
    })

    it('excludes an image embedded in a published post richtext body from the orphans (#736)', async () => {
      await trackMedia(RICHTEXT_KEY, 9)
      await referenceFromRichtextBody(RICHTEXT_KEY)

      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.orphanTotal).toBe(51)
      expect(body.orphans.map(file => file.key)).not.toContain(RICHTEXT_KEY)
    })

    it("excludes a user's active avatar from the orphans (#736)", async () => {
      await trackMedia(AVATAR_KEY, 5)
      await referenceFromAvatar(AVATAR_KEY)

      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.orphanTotal).toBe(51)
      expect(body.orphans.map(file => file.key)).not.toContain(AVATAR_KEY)
    })

    it('excludes a file referenced only by an entry template from the orphans', async () => {
      await trackMedia(TEMPLATE_KEY, 5)
      await referenceFromEntryTemplate(TEMPLATE_KEY)

      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.orphanTotal).toBe(51)
      expect(body.orphans.map(file => file.key)).not.toContain(TEMPLATE_KEY)
    })

    it('excludes a file referenced only inside a repeater field from the orphans', async () => {
      await trackMedia(REPEATER_KEY, 5)
      // The old scan read file, richtext and json columns only, so a repeater column hid its files.
      await createEntryIn('storage_gallery', { slides: [{ image_url: `http://localhost/api/media/${REPEATER_KEY}` }] })

      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.orphanTotal).toBe(51)
      expect(body.orphans.map(file => file.key)).not.toContain(REPEATER_KEY)
    })

    it('excludes a file referenced only by an entry of a soft-deleted seed from the orphans', async () => {
      // The old scan listed active seeds only, so a soft-deleted seed's file showed as an orphan and could be deleted for good.
      await trackMedia(ARCHIVED_KEY, 5)
      await createEntryIn('storage_archive', { image: `http://localhost/api/media/${ARCHIVED_KEY}` })
      await harness.db.prepare("UPDATE seeds SET source = 'runtime' WHERE slug = 'storage_archive'").run()
      const softDeleted = await admin.delete('/api/seeds/storage_archive')
      if (softDeleted.status !== 200) throw new Error(`seed soft delete returned ${softDeleted.status}: ${await softDeleted.text()}`)

      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.orphanTotal).toBe(51)
      expect(body.orphans.map(file => file.key)).not.toContain(ARCHIVED_KEY)
    })

    it('excludes a file referenced only in CDN form from the orphans', async () => {
      // The old matcher only recognised `/api/media/` URLs, so a reference written with `MEDIA_CDN_URL` showed its file as an orphan.
      await trackMedia(CDN_KEY, 5)
      await createEntryIn('posts', { image: `${CDN_URL}/${CDN_KEY}` })

      const response = await admin.get('/api/settings/storage')

      expect(response.status).toBe(200)
      const body = await response.json<StorageBody>()
      expect(body.orphanTotal).toBe(51)
      expect(body.orphans.map(file => file.key)).not.toContain(CDN_KEY)
    })
  })

  describe('POST /api/settings/storage/orphans/delete', () => {
    it('deletes a reviewed orphan from R2 and the media registry and decrements the storage counter', async () => {
      await trackMedia(ORPHAN_KEY, 12)

      const response = await admin.post('/api/settings/storage/orphans/delete', { keys: [ORPHAN_KEY] })

      expect(response.status).toBe(200)
      const body = await response.json<{ deleted: string[]; failed: unknown[]; totalBytes: number; fileCount: number }>()
      expect(body).toEqual({ deleted: [ORPHAN_KEY], failed: [], totalBytes: 988, fileCount: 51 })
      expect(await env.MEDIA_BUCKET.head(ORPHAN_KEY)).toBeNull()
      expect(await countTracked([ORPHAN_KEY])).toBe(0)
      expect(await storageCounter()).toBe(988)
    })

    it('refuses the whole selection when a key gained a draft reference after review', async () => {
      await trackMedia(ORPHAN_KEY, 12)
      await trackMedia(DRAFT_KEY, 7)
      await referenceFromDraft(DRAFT_KEY)

      const response = await admin.post('/api/settings/storage/orphans/delete', { keys: [ORPHAN_KEY, DRAFT_KEY] })

      expect(response.status).toBe(409)
      const body = await response.json<{ type: string; keys: string[] }>()
      expect(body).toEqual({ type: 'settings-storage-orphan-referenced', keys: [DRAFT_KEY] })
      expect(await env.MEDIA_BUCKET.head(ORPHAN_KEY)).not.toBeNull()
      expect(await env.MEDIA_BUCKET.head(DRAFT_KEY)).not.toBeNull()
      expect(await countTracked([ORPHAN_KEY, DRAFT_KEY])).toBe(2)
      expect(await storageCounter()).toBe(1000)
    })

    it("refuses to delete a key that is a user's active avatar (#736)", async () => {
      await trackMedia(AVATAR_KEY, 5)
      await referenceFromAvatar(AVATAR_KEY)

      const response = await admin.post('/api/settings/storage/orphans/delete', { keys: [AVATAR_KEY] })

      expect(response.status).toBe(409)
      const body = await response.json<{ type: string; keys: string[] }>()
      expect(body).toEqual({ type: 'settings-storage-orphan-referenced', keys: [AVATAR_KEY] })
      expect(await env.MEDIA_BUCKET.head(AVATAR_KEY)).not.toBeNull()
      expect(await countTracked([AVATAR_KEY])).toBe(1)
      expect(await storageCounter()).toBe(1000)
    })

    it('refuses to delete a key an entry template references', async () => {
      await trackMedia(TEMPLATE_KEY, 5)
      await referenceFromEntryTemplate(TEMPLATE_KEY)

      const response = await admin.post('/api/settings/storage/orphans/delete', { keys: [TEMPLATE_KEY] })

      expect(response.status).toBe(409)
      const body = await response.json<{ type: string; keys: string[] }>()
      expect(body).toEqual({ type: 'settings-storage-orphan-referenced', keys: [TEMPLATE_KEY] })
      expect(await env.MEDIA_BUCKET.head(TEMPLATE_KEY)).not.toBeNull()
      expect(await countTracked([TEMPLATE_KEY])).toBe(1)
      expect(await storageCounter()).toBe(1000)
    })

    it('refuses to delete a key embedded in a published richtext body (#736)', async () => {
      await trackMedia(RICHTEXT_KEY, 9)
      await referenceFromRichtextBody(RICHTEXT_KEY)

      const response = await admin.post('/api/settings/storage/orphans/delete', { keys: [RICHTEXT_KEY] })

      expect(response.status).toBe(409)
      const body = await response.json<{ type: string; keys: string[] }>()
      expect(body).toEqual({ type: 'settings-storage-orphan-referenced', keys: [RICHTEXT_KEY] })
      expect(await env.MEDIA_BUCKET.head(RICHTEXT_KEY)).not.toBeNull()
      expect(await countTracked([RICHTEXT_KEY])).toBe(1)
      expect(await storageCounter()).toBe(1000)
    })

    it('refuses to delete a key held only by a confidential file field', async () => {
      await trackMedia(VAULT_KEY, 5)
      // Confidential values are stored encrypted, so the old scan could not see a URL inside them.
      await createEntryIn('storage_vault', { secret_file: `http://localhost/api/media/${VAULT_KEY}` })

      const response = await admin.post('/api/settings/storage/orphans/delete', { keys: [VAULT_KEY] })

      expect(response.status).toBe(409)
      const body = await response.json<{ type: string; keys: string[] }>()
      expect(body).toEqual({ type: 'settings-storage-orphan-referenced', keys: [VAULT_KEY] })
      expect(await env.MEDIA_BUCKET.head(VAULT_KEY)).not.toBeNull()
      expect(await countTracked([VAULT_KEY])).toBe(1)
      expect(await storageCounter()).toBe(1000)
    })

    it('refuses a key that is not tracked media without deleting the rest of the selection', async () => {
      await trackMedia(ORPHAN_KEY, 12)

      const response = await admin.post('/api/settings/storage/orphans/delete', { keys: [ORPHAN_KEY, 'untracked.png'] })

      expect(response.status).toBe(404)
      const body = await response.json<{ type: string; keys: string[] }>()
      expect(body).toEqual({ type: 'settings-storage-orphan-not-found', keys: ['untracked.png'] })
      expect(await env.MEDIA_BUCKET.head(ORPHAN_KEY)).not.toBeNull()
      expect(await countTracked([ORPHAN_KEY])).toBe(1)
      expect(await storageCounter()).toBe(1000)
    })

    it("refuses another user's orphan to a holder of global media:delete without media:delete_any", async () => {
      // Same owner-or-media:delete_any@* rule as DELETE /api/upload/:key; the RBAC gate alone admits this editor.
      await harness.db.batch([
        harness.db.prepare('INSERT INTO roles (id, name) VALUES (?, ?)').bind(MEDIA_DELETER_ROLE_ID, 'Media deleter'),
        harness.db.prepare('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)').bind(MEDIA_DELETER_ROLE_ID, 'media:delete'),
        harness.db
          .prepare('INSERT INTO user_role_assignments (id, user_id, role_id, scope) VALUES (?, ?, ?, ?)')
          .bind('ura_storage_editor', CANONICAL_USERS.editor.id, MEDIA_DELETER_ROLE_ID, '*'),
      ])
      await trackMedia(ORPHAN_KEY, 12)
      const editor = await harness.asUser('editor')

      const response = await editor.post('/api/settings/storage/orphans/delete', { keys: [ORPHAN_KEY] })

      expect(response.status).toBe(403)
      const body = await response.json<{ type: string; keys: string[] }>()
      expect(body).toEqual({ type: 'settings-storage-orphan-forbidden', keys: [ORPHAN_KEY] })
      expect(await env.MEDIA_BUCKET.head(ORPHAN_KEY)).not.toBeNull()
      expect(await countTracked([ORPHAN_KEY])).toBe(1)
    })

    it("a media:delete_any@* holder deletes another user's orphan", async () => {
      await trackMedia(ORPHAN_KEY, 12, CANONICAL_USERS.editor.id)

      const response = await admin.post('/api/settings/storage/orphans/delete', { keys: [ORPHAN_KEY] })

      expect(response.status).toBe(200)
      const body = await response.json<{ deleted: string[]; failed: unknown[]; totalBytes: number; fileCount: number }>()
      expect(body).toEqual({ deleted: [ORPHAN_KEY], failed: [], totalBytes: 988, fileCount: 51 })
      expect(await env.MEDIA_BUCKET.head(ORPHAN_KEY)).toBeNull()
      expect(await countTracked([ORPHAN_KEY])).toBe(0)
      expect(await storageCounter()).toBe(988)
    })

    it('rejects a selection that is missing, empty, duplicated, oversized or not a list of key strings', async () => {
      const baselineKeys = Array.from({ length: 51 }, (_, index) => `media/file-${index}.png`)
      const invalidBodies: unknown[] = [
        {},
        { keys: [] },
        { keys: ['media/file-0.png', 'media/file-0.png'] },
        { keys: [42] },
        { keys: [''] },
        // One orphan report page (50) is the largest selection a reviewer can make at once.
        { keys: baselineKeys },
      ]

      for (const invalidBody of invalidBodies) {
        const response = await admin.post('/api/settings/storage/orphans/delete', invalidBody)
        expect(response.status).toBe(400)
        expect((await response.json<{ type: string }>()).type).toBe('settings-storage-invalid-orphan-keys')
      }
      expect(await countTracked(baselineKeys)).toBe(51)
    })
  })
})
