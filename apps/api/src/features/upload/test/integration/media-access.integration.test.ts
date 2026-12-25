// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Upload slice — who may read a stored file, integration tier (real D1, real R2 through Miniflare).
 * A file is public only while a public field of a live entry in a publicly readable seed references it;
 * every other file is served only through a short-lived signed URL handed out by the authenticated API.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const PNG_1X1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

interface UploadBody { url: string; key: string }
interface EntryBody { id: string; data: { image?: string | null; id_document?: string | null } }
interface SeedRecordBody { definition: { branches: Array<Record<string, unknown>> } & Record<string, unknown> }

describe('upload slice — media access integration (real D1, real R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  let visitor: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    visitor = harness.anonymous()
  })

  async function upload(name: string): Promise<UploadBody> {
    const form = new FormData()
    form.set('file', new File([PNG_1X1], name, { type: 'image/png' }))
    const response = await admin.request('/api/upload', { method: 'POST', body: form })
    expect(response.status).toBe(200)
    return response.json<UploadBody>()
  }

  /** A seed shaped like the issue's HR case: no public read, one plain file field. */
  async function createApplicationsSeed(slug: string, extra: Record<string, unknown> = {}): Promise<void> {
    const response = await admin.post('/api/seeds', {
      slug,
      label: slug,
      branches: [
        { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
        { alias: 'id_document', label: 'ID document', type: 'file' },
      ],
      ...extra,
    })
    expect(response.status).toBe(201)
  }

  async function createPost(image: string, status = 'published'): Promise<EntryBody> {
    const response = await admin.post('/api/content/posts', { title: 'With image', slug: 'with-image', status, image })
    expect(response.status).toBe(201)
    return response.json<EntryBody>()
  }

  async function signedUrlFor(slug: string, id: string, alias: 'image' | 'id_document'): Promise<URL> {
    const response = await admin.get(`/api/content/${slug}/${id}`)
    expect(response.status).toBe(200)
    const entry = await response.json<EntryBody>()
    return new URL(entry.data[alias] ?? '', 'http://localhost')
  }

  function pathOf(url: URL): string {
    return `${url.pathname}${url.search}`
  }

  describe('GET /api/media/:key', () => {
    it('a file referenced only by a seed without public read is 404 to an anonymous caller', async () => {
      // The defect: the route checked only that the file was registered, so the field that holds it
      // (a seed nobody may read publicly) never decided who could download it.
      await createApplicationsSeed('applications')
      const file = await upload('passport.png')
      const created = await admin.post('/api/content/applications', { title: 'Jane', slug: 'jane', id_document: file.url })
      expect(created.status).toBe(201)

      const response = await visitor.get(`/api/media/${file.key}`)

      expect(response.status).toBe(404)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
    })

    it('a file referenced only by a field hidden from the public API is 404 to an anonymous caller', async () => {
      await createApplicationsSeed('hidden_files', {
        allowPublicRead: true,
        branches: [
          { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
          { alias: 'id_document', label: 'ID document', type: 'file', policies: { classification: 'internal' } },
        ],
      })
      const file = await upload('passport.png')
      const created = await admin.post('/api/content/hidden_files', { title: 'Jane', slug: 'jane', id_document: file.url })
      expect(created.status).toBe(201)

      const response = await visitor.get(`/api/media/${file.key}`)

      expect(response.status).toBe(404)
    })

    it('a file no entry references yet is 404 to an anonymous caller', async () => {
      const file = await upload('draft-photo.png')

      const response = await visitor.get(`/api/media/${file.key}`)

      expect(response.status).toBe(404)
    })

    it('a file in a public field of a live entry of a publicly readable seed is served publicly and immutably', async () => {
      const file = await upload('cover.png')
      await createPost(file.url)

      const response = await visitor.get(`/api/media/${file.key}`)

      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG_1X1)
    })

    it('a file inside a public group of a published entry is served to an anonymous caller', async () => {
      await createApplicationsSeed('grouped_files', {
        allowPublicRead: true,
        branches: [
          { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
          {
            alias: 'hero',
            label: 'Hero',
            type: 'group',
            fields: [
              { alias: 'image', label: 'Image', type: 'file' },
              { alias: 'alt', label: 'Alt text', type: 'text' },
            ],
          },
        ],
      })
      const file = await upload('hero.png')
      const created = await admin.post('/api/content/grouped_files', {
        title: 'Home',
        slug: 'home',
        status: 'published',
        hero: { image: file.url, alt: 'A beech' },
      })
      expect(created.status, await created.clone().text()).toBe(201)

      const response = await visitor.get(`/api/media/${file.key}`)

      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    })

    it('a file in a public field of an unpublished entry is 404 to an anonymous caller', async () => {
      // The public API returns only published entries (PUBLIC_PUBLISHED_ONLY, on by default), so a draft's
      // files must not be reachable before the entry itself is.
      const file = await upload('cover.png')
      await createPost(file.url, 'draft')

      const response = await visitor.get(`/api/media/${file.key}`)

      expect(response.status).toBe(404)
    })

    it('a public file stops being public once its entry is trashed', async () => {
      const file = await upload('cover.png')
      const post = await createPost(file.url)
      expect((await visitor.get(`/api/media/${file.key}`)).status).toBe(200)
      expect((await admin.delete(`/api/content/posts/${post.id}`)).status).toBe(200)

      const response = await visitor.get(`/api/media/${file.key}`)

      expect(response.status).toBe(404)
    })

    it('a public file stops being public once its field is hidden from the public API', async () => {
      // `posts` is manifest-owned and cannot be edited over HTTP, so the reclassified seed is created here.
      await createApplicationsSeed('reclassified', { allowPublicRead: true })
      const file = await upload('passport.png')
      const created = await admin.post('/api/content/reclassified', { title: 'Jane', slug: 'jane', status: 'published', id_document: file.url })
      expect(created.status).toBe(201)
      expect((await visitor.get(`/api/media/${file.key}`)).status).toBe(200)
      const record = await (await admin.get('/api/seeds/reclassified')).json<SeedRecordBody>()
      const branches = record.definition.branches.map((branch) =>
        branch.alias === 'id_document' ? { ...branch, policies: { public: false } } : branch)
      const reclassified = await admin.put('/api/seeds/reclassified', { ...record.definition, branches })
      expect(reclassified.status, await reclassified.clone().text()).toBe(200)

      const response = await visitor.get(`/api/media/${file.key}`)

      expect(response.status).toBe(404)
    })

    it('the signed URL the authenticated API returns serves a private file with private caching', async () => {
      await createApplicationsSeed('signed_apps')
      const file = await upload('passport.png')
      const created = await (await admin.post('/api/content/signed_apps', { title: 'Jane', slug: 'jane', id_document: file.url })).json<EntryBody>()
      const signed = await signedUrlFor('signed_apps', created.id, 'id_document')

      const response = await visitor.get(pathOf(signed))

      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toMatch(/^private, max-age=\d+$/)
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG_1X1)
    })

    it('a signed URL past its expiry is 404', async () => {
      await createApplicationsSeed('expired_apps')
      const file = await upload('passport.png')
      const created = await (await admin.post('/api/content/expired_apps', { title: 'Jane', slug: 'jane', id_document: file.url })).json<EntryBody>()
      const signed = await signedUrlFor('expired_apps', created.id, 'id_document')
      // Past the longest life a signature can have (two 15-minute windows).
      harness.clock.advance(31 * 60 * 1000)

      const response = await visitor.get(pathOf(signed))

      expect(response.status).toBe(404)
    })

    it('a signature minted for another key is 404', async () => {
      await createApplicationsSeed('swapped_apps')
      const file = await upload('passport.png')
      const other = await upload('other.png')
      const created = await (await admin.post('/api/content/swapped_apps', { title: 'Jane', slug: 'jane', id_document: file.url })).json<EntryBody>()
      const signed = await signedUrlFor('swapped_apps', created.id, 'id_document')

      const response = await visitor.get(`/api/media/${other.key}${signed.search}`)

      expect(response.status).toBe(404)
    })
  })

  describe('authenticated API', () => {
    it('stores the canonical media URL when an entry is saved with a signed one', async () => {
      await createApplicationsSeed('canonical_apps')
      const file = await upload('passport.png')
      const created = await (await admin.post('/api/content/canonical_apps', { title: 'Jane', slug: 'jane', id_document: file.url })).json<EntryBody>()
      const signed = await signedUrlFor('canonical_apps', created.id, 'id_document')

      const response = await admin.put(`/api/content/canonical_apps/${created.id}`, { title: 'Jane', id_document: signed.toString() })

      expect(response.status).toBe(200)
      const row = await harness.db.prepare('SELECT id_document FROM content_canonical_apps WHERE id = ?').bind(created.id).first<{ id_document: string }>()
      // The upload response already carries a grant; what is stored must be the bare URL.
      expect(row?.id_document).toBe(`http://localhost/api/media/${file.key}`)
    })
  })
})
