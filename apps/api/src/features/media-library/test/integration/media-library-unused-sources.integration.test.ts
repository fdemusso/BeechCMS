// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media library slice — what the unused filter counts as a reference, integration tier.
 * Regression guards: these were the storage report's guards (#736). The library's unused filter is now
 * the only place that answers "unused", so they live here.
 * Real D1 (Miniflare). Files are tracked with direct SQL; references are created through the real routes.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type MediaLibraryFilesResponse } from '@beechcms/core'
import {
  CANONICAL_SEEDS,
  createEntryTemplateWith,
  createEntryWith,
  createTestHarness,
  localMediaUrl,
  saveDraftWith,
  setAvatar,
  trackMediaFile,
  type TestClient,
  type TestHarness,
} from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
const UNUSED_FILES = '/api/media-library/files?unused=true'
const CONTROL_KEY = 'unreferenced-control.png'
const CDN_URL = 'https://cdn.example.com'
const PRIVACY_MASTER_KEY = 'test-master-key-32-chars-long!!'

// The canonical set has no repeater or confidential file field, so the suite declares its own.
const galleryUnderTest = defineSeed({
  slug: 'unused_gallery',
  label: 'Unused Gallery',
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
  slug: 'unused_vault',
  label: 'Unused Vault',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'secret_file', label: 'Secret file', type: 'file', policies: { classification: 'confidential' } },
  ],
})

const archiveUnderTest = defineSeed({
  slug: 'unused_archive',
  label: 'Unused Archive',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'image', label: 'Image', type: 'file' },
  ],
})

describe('media-library slice — unused sources (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  /** Tracks the file under test and an unreferenced control, so an empty list cannot pass by accident. */
  async function trackWithControl(key: string): Promise<void> {
    await trackMediaFile(env.DB, { key, uploadedBy: '' })
    await trackMediaFile(env.DB, { key: CONTROL_KEY, uploadedBy: '' })
  }

  async function expectOnlyControlUnused(response: Response): Promise<void> {
    expect(response.status).toBe(200)
    const body = await response.json<MediaLibraryFilesResponse>()
    expect(body.items.map((item) => item.key)).toEqual([CONTROL_KEY])
    expect(body.unused?.files).toBe(1)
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
      seeds: [...CANONICAL_SEEDS, galleryUnderTest, vaultUnderTest, archiveUnderTest],
      env: { MEDIA_BUCKET: bucket, MEDIA_CDN_URL: CDN_URL, PRIVACY_MASTER_KEY },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  describe('GET /api/media-library/files?unused=true', () => {
    it('leaves out a file referenced only by a post draft', async () => {
      await trackWithControl('draft-only.png')
      const postId = await createEntryWith(admin, 'posts', { title: 'Draft owner' })
      // A draft-only reference is still a reference: listing it would offer it for deletion.
      await saveDraftWith(admin, 'posts', postId, { image: localMediaUrl('draft-only.png') })

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })

    it('leaves out an image embedded in a published post rich text body', async () => {
      await trackWithControl('richtext-img.png')
      await createEntryWith(admin, 'posts', {
        title: 'Richtext owner',
        body: `<p><img src="${localMediaUrl('richtext-img.png')}"></p>`,
      })

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })

    it("leaves out a user's active avatar", async () => {
      await trackWithControl('avatar-user.png')
      await setAvatar(admin, 'avatar-user.png')

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })

    it('leaves out a file referenced only by an entry template', async () => {
      await trackWithControl('template-cover.png')
      await createEntryTemplateWith(admin, 'posts', 'Cover template', { image: localMediaUrl('template-cover.png') })

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })

    it('leaves out a file referenced only inside a repeater field', async () => {
      await trackWithControl('repeater-slide.png')
      // The old scan read file, richtext and json columns only, so a repeater column hid its files.
      await createEntryWith(admin, 'unused_gallery', {
        title: 'Holder',
        slides: [{ image_url: localMediaUrl('repeater-slide.png') }],
      })

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })

    it('leaves out a file referenced only inside a group field', async () => {
      await trackWithControl('group-cover.png')
      await createEntryWith(admin, 'posts', { title: 'Holder', cover: { image: localMediaUrl('group-cover.png'), alt: 'Alt' } })

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })

    it('leaves out a file referenced only by an entry of a soft-deleted seed', async () => {
      // The old scan listed active seeds only, so a soft-deleted seed's file showed as unused and could be deleted for good.
      await trackWithControl('archived-entry.png')
      await createEntryWith(admin, 'unused_archive', { title: 'Holder', image: localMediaUrl('archived-entry.png') })
      await env.DB.prepare("UPDATE seeds SET source = 'runtime' WHERE slug = 'unused_archive'").run()
      const softDeleted = await admin.delete('/api/seeds/unused_archive')
      if (softDeleted.status !== 200) throw new Error(`seed soft delete returned ${softDeleted.status}: ${await softDeleted.text()}`)

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })

    it('leaves out a file referenced only in CDN form', async () => {
      // The CDN fronts the Worker route: another origin in front of `/api/media/` is still a reference.
      await trackWithControl('cdn-form.png')
      await createEntryWith(admin, 'posts', { title: 'Holder', image: `${CDN_URL}/api/media/cdn-form.png` })

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })

    it('leaves out a file held only by a confidential file field', async () => {
      // Confidential values are stored encrypted, so the old scan could not see a URL inside them.
      await trackWithControl('vault-file.png')
      await createEntryWith(admin, 'unused_vault', { title: 'Holder', secret_file: localMediaUrl('vault-file.png') })

      const response = await admin.get(UNUSED_FILES)

      await expectOnlyControlUnused(response)
    })
  })
})
