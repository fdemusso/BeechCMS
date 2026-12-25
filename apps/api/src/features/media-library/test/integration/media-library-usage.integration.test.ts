// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media library slice — "used by" and usage counts, integration tier.
 * Real D1 and R2 (Miniflare). Files are tracked with direct SQL because `media_objects` is structural
 * and the unused summary needs control over sizes; references are created through the real routes.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type MediaLibraryFilesResponse, type MediaUsageReport } from '@beechcms/core'
import {
  CANONICAL_SEEDS,
  CANONICAL_USERS,
  createEntryTemplateWith,
  createEntryWith,
  createTestHarness,
  grantCustomRole,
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
const FILES = '/api/media-library/files'
const PRIVACY_MASTER_KEY = 'test-master-key-32-chars-long!!'
const OTHER_PRIVACY_MASTER_KEY = 'different-master-key-32-chars!!!'

interface ErrorBody { error: string }

// The canonical set has no confidential file field, so the regression guard declares its own seed.
const vaultUnderTest = defineSeed({
  slug: 'usage_vault',
  label: 'Usage Vault',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'secret_file', label: 'Secret file', type: 'file', policies: { classification: 'confidential' } },
  ],
})

describe('media-library slice — usage (real D1)', () => {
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

  async function readUsage(key: string): Promise<Response> {
    return editor.get(`${FILES}/${key}/usage`)
  }

  async function listPage(query: string): Promise<Response> {
    return editor.get(`${FILES}?${query}`)
  }

  beforeEach(async () => {
    // Custom roles (and their assignments, via FK cascade) outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    await env.DB.prepare('DELETE FROM entry_templates').run()
    await env.DB.prepare('UPDATE users SET avatar_url = NULL').run()
    await startHarness()
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:read'])
  })

  describe('GET /api/media-library/files/:key/usage', () => {
    it('reports a live entry with seed label, title, field label, state and total', async () => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'])
      await trackMediaFile(env.DB, { key: 'cover.png' })
      const entryId = await createEntryWith(admin, 'posts', { title: 'Hello', image: localMediaUrl('cover.png') })

      const response = await editor.get(`${FILES}/cover.png/usage`)

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()
      expect(report).toMatchObject({ key: 'cover.png', total: 1, hiddenCount: 0 })
      expect(report.sources).toEqual([
        {
          kind: 'entry',
          seedSlug: 'posts',
          seedLabel: 'Posts',
          entryId,
          title: 'Hello',
          fields: [{ alias: 'image', label: 'Featured Image' }],
          state: 'live',
        },
      ])
    })

    it('lists an entry holding the file in two fields as one line with both fields', async () => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'])
      await trackMediaFile(env.DB, { key: 'both.png' })
      await createEntryWith(admin, 'posts', {
        title: 'Two fields',
        image: localMediaUrl('both.png'),
        body: `<p><img src="${localMediaUrl('both.png')}"></p>`,
      })

      const response = await readUsage('both.png')

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()

      expect(report.total).toBe(1)
      expect(report.sources).toHaveLength(1)
      expect(report.sources[0]).toMatchObject({
        kind: 'entry',
        fields: [{ alias: 'body', label: 'Body' }, { alias: 'image', label: 'Featured Image' }],
      })
    })

    it('reports state draft for a file held only by a draft', async () => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'])
      await trackMediaFile(env.DB, { key: 'draft.png' })
      const entryId = await createEntryWith(admin, 'posts', { title: 'Has draft' })
      await saveDraftWith(admin, 'posts', entryId, { image: localMediaUrl('draft.png') })

      const response = await readUsage('draft.png')

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()

      expect(report.sources).toMatchObject([{ kind: 'entry', entryId, state: 'draft' }])
    })

    it('reports state trash for a file held by a trashed entry', async () => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'])
      await trackMediaFile(env.DB, { key: 'trashed.png' })
      const entryId = await createEntryWith(admin, 'posts', { title: 'Soon trashed', image: localMediaUrl('trashed.png') })
      await admin.delete(`/api/content/posts/${entryId}`)

      const response = await readUsage('trashed.png')

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()

      expect(report.sources).toMatchObject([{ kind: 'entry', entryId, state: 'trash' }])
    })

    it.each([
      { field: 'a group', key: 'in-group.png', value: { cover: { image: localMediaUrl('in-group.png'), alt: 'Alt' } }, fields: [{ alias: 'cover', label: 'Cover' }] },
      { field: 'a repeater row', key: 'in-row.png', value: { gallery: [{ image: localMediaUrl('in-row.png') }] }, fields: [{ alias: 'gallery', label: 'Gallery' }] },
    ])('reports a file held only inside $field, naming that field', async ({ key, value, fields }) => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'])
      await trackMediaFile(env.DB, { key })
      const entryId = await createEntryWith(admin, 'posts', { title: 'Holder', ...value })

      const response = await readUsage(key)

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()
      expect(report.sources).toMatchObject([{ kind: 'entry', entryId, title: 'Holder', fields, state: 'live' }])
    })

    it('reports state draft for a file held only by the group of a draft', async () => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'])
      await trackMediaFile(env.DB, { key: 'draft-group.png' })
      const entryId = await createEntryWith(admin, 'posts', { title: 'Has draft' })
      await saveDraftWith(admin, 'posts', entryId, { cover: { image: localMediaUrl('draft-group.png'), alt: 'Alt' } })

      const response = await readUsage('draft-group.png')

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()
      expect(report.sources).toMatchObject([{ kind: 'entry', entryId, fields: [{ alias: 'cover' }], state: 'draft' }])
    })

    it('reports state trash for a file held by the group of a trashed entry', async () => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'])
      await trackMediaFile(env.DB, { key: 'trashed-group.png' })
      const entryId = await createEntryWith(admin, 'posts', { title: 'Soon trashed', cover: { image: localMediaUrl('trashed-group.png'), alt: 'Alt' } })
      await admin.delete(`/api/content/posts/${entryId}`)

      const response = await readUsage('trashed-group.png')

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()
      expect(report.sources).toMatchObject([{ kind: 'entry', entryId, fields: [{ alias: 'cover' }], state: 'trash' }])
    })

    it('reports an entry template line with the template name', async () => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'])
      await trackMediaFile(env.DB, { key: 'template.png' })
      const templateId = await createEntryTemplateWith(admin, 'posts', 'Cover template', { image: localMediaUrl('template.png') })

      const response = await readUsage('template.png')

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()

      expect(report.sources).toEqual([
        { kind: 'entry_template', seedSlug: 'posts', seedLabel: 'Posts', templateId, name: 'Cover template' },
      ])
    })

    it('names the avatar owner only to that user or to a holder of manage_users', async () => {
      await trackMediaFile(env.DB, { key: 'mine.png' })
      await trackMediaFile(env.DB, { key: 'theirs.png' })
      await setAvatar(editor, 'mine.png')
      await setAvatar(admin, 'theirs.png')

      const ownResponse = await readUsage('mine.png')
      const otherResponse = await readUsage('theirs.png')

      expect(ownResponse.status).toBe(200)
      expect(otherResponse.status).toBe(200)
      const ownReport = await ownResponse.json<MediaUsageReport>()
      const otherReport = await otherResponse.json<MediaUsageReport>()
      expect(ownReport.sources).toEqual([{ kind: 'avatar', userId: CANONICAL_USERS.editor.id, name: CANONICAL_USERS.editor.name }])
      expect(otherReport.sources).toEqual([{ kind: 'avatar', userId: CANONICAL_USERS.admin.id, name: null }])
    })

    it('counts a reference in a seed the reader may not read as hiddenCount without naming it', async () => {
      await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read'], 'authors')
      await trackMediaFile(env.DB, { key: 'secret.png' })
      await createEntryWith(admin, 'posts', { title: 'Private post', image: localMediaUrl('secret.png') })

      const response = await readUsage('secret.png')

      expect(response.status).toBe(200)
      const report = await response.json<MediaUsageReport>()

      expect(report).toEqual({ key: 'secret.png', total: 1, sources: [], hiddenCount: 1 })
    })

    it('answers 404 media_file_not_found for a key with no tracking row', async () => {
      const response = await editor.get(`${FILES}/ghost.png/usage`)

      expect(response.status).toBe(404)
      expect((await response.json<ErrorBody>()).error).toBe('media_file_not_found')
    })

    it('refuses a reader without media:read with 403 forbidden', async () => {
      await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
      await trackMediaFile(env.DB, { key: 'cover.png' })

      const response = await editor.get(`${FILES}/cover.png/usage`)

      expect(response.status).toBe(403)
      expect((await response.json<ErrorBody>()).error).toBe('forbidden')
    })
  })

  describe('GET /api/media-library/files — usage counts and the unused filter', () => {
    it('gives every item a usageCount: 2 for a file used by an entry and a template, 0 for an unused one', async () => {
      await trackMediaFile(env.DB, { key: 'used.png' })
      await trackMediaFile(env.DB, { key: 'free.png' })
      await createEntryWith(admin, 'posts', { title: 'Holder', image: localMediaUrl('used.png') })
      await createEntryTemplateWith(admin, 'posts', 'Template', { image: localMediaUrl('used.png') })

      const response = await editor.get(FILES)

      expect(response.status).toBe(200)
      const page = await response.json<MediaLibraryFilesResponse>()
      expect(Object.fromEntries(page.items.map((item) => [item.key, item.usageCount]))).toEqual({ 'used.png': 2, 'free.png': 0 })
      expect(page.unused).toBeNull()
    })

    it('unused=true lists only unreferenced files across folders and summarizes their exact count and bytes', async () => {
      const folderId = (await (await admin.post('/api/media-library/folders', { name: 'Brand' })).json<{ id: string }>()).id
      await trackMediaFile(env.DB, { key: 'used.png', sizeBytes: 5 })
      await trackMediaFile(env.DB, { key: 'root-free.png', sizeBytes: 10 })
      await trackMediaFile(env.DB, { key: 'nested-free.png', sizeBytes: 20, folderId })
      await createEntryWith(admin, 'posts', { title: 'Holder', image: localMediaUrl('used.png') })

      const response = await editor.get(`${FILES}?unused=true`)

      expect(response.status).toBe(200)
      const page = await response.json<MediaLibraryFilesResponse>()
      expect(page.items.map((item) => item.key).sort()).toEqual(['nested-free.png', 'root-free.png'])
      expect(page.items.find((item) => item.key === 'nested-free.png')?.folderPath).toEqual([{ id: folderId, name: 'Brand' }])
      expect(page.items.every((item) => item.usageCount === 0)).toBe(true)
      expect(page.unused).toEqual({ files: 2, bytes: 30 })
    })

    it('folder=all&unused=true returns the same items and summary as unused=true', async () => {
      const folderId = (await (await admin.post('/api/media-library/folders', { name: 'Brand' })).json<{ id: string }>()).id
      await trackMediaFile(env.DB, { key: 'used.png', sizeBytes: 5 })
      await trackMediaFile(env.DB, { key: 'root-free.png', sizeBytes: 10 })
      await trackMediaFile(env.DB, { key: 'nested-free.png', sizeBytes: 20, folderId })
      await createEntryWith(admin, 'posts', { title: 'Holder', image: localMediaUrl('used.png') })
      const unusedAlone = await (await editor.get(`${FILES}?unused=true&sort=name`)).json<MediaLibraryFilesResponse>()

      const response = await editor.get(`${FILES}?folder=all&unused=true&sort=name`)

      expect(response.status).toBe(200)
      const page = await response.json<MediaLibraryFilesResponse>()
      expect(page.items.map((item) => item.key)).toEqual(['nested-free.png', 'root-free.png'])
      expect(page.items).toEqual(unusedAlone.items)
      expect(page.unused).toEqual({ files: 2, bytes: 30 })
    })

    it('unused=true&type=document narrows both the items and the summary', async () => {
      await trackMediaFile(env.DB, { key: 'free.png', sizeBytes: 10 })
      await trackMediaFile(env.DB, { key: 'free.pdf', sizeBytes: 40, mimeType: 'application/pdf' })

      const response = await listPage('unused=true&type=document')

      expect(response.status).toBe(200)
      const page = await response.json<MediaLibraryFilesResponse>()
      expect(page.items.map((item) => item.key)).toEqual(['free.pdf'])
      expect(page.unused).toEqual({ files: 1, bytes: 40 })
    })

    it('paging unused=true with limit=1 yields every unused file exactly once', async () => {
      for (const [index, key] of ['a.png', 'b.png', 'c.png'].entries()) {
        await trackMediaFile(env.DB, { key, createdAt: 100 + index })
      }
      await trackMediaFile(env.DB, { key: 'used.png' })
      await createEntryWith(admin, 'posts', { title: 'Holder', image: localMediaUrl('used.png') })

      const keys: string[] = []
      let cursor: string | null = null
      do {
        const cursorQuery: string = cursor === null ? '' : `&cursor=${cursor}`
        const response: Response = await listPage(`unused=true&limit=1${cursorQuery}`)
        expect(response.status).toBe(200)
        const page: MediaLibraryFilesResponse = await response.json<MediaLibraryFilesResponse>()
        keys.push(...page.items.map((item) => item.key))
        cursor = page.nextCursor
      } while (cursor !== null)

      expect(keys.sort()).toEqual(['a.png', 'b.png', 'c.png'])
    })

    it('answers 503 media_usage_unavailable for unused=true and usageCount null for a plain listing when a value cannot be read', async () => {
      // Regression guard: a confidential value written under one privacy key and read under another makes the
      // scan reject. Reporting every file unused in that state would offer files in use for deletion.
      // The other key is injected per client: restarting the harness would clear the content rows.
      await startHarness({ PRIVACY_MASTER_KEY }, [vaultUnderTest])
      await trackMediaFile(env.DB, { key: 'vault.png' })
      await createEntryWith(admin, 'usage_vault', { title: 'Sealed', secret_file: localMediaUrl('vault.png') })
      const editorWithOtherKey = await harness.asUser('editor', { env: { PRIVACY_MASTER_KEY: OTHER_PRIVACY_MASTER_KEY } })

      const unusedResponse = await editorWithOtherKey.get(`${FILES}?unused=true`)
      const plainResponse = await editorWithOtherKey.get(FILES)

      expect(unusedResponse.status).toBe(503)
      expect((await unusedResponse.json<ErrorBody>()).error).toBe('media_usage_unavailable')
      expect(plainResponse.status).toBe(200)
      expect((await plainResponse.json<MediaLibraryFilesResponse>()).items[0].usageCount).toBeNull()
    })
  })
})
