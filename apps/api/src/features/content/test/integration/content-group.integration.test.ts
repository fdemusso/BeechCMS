// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — group field integration tier (real D1).
 * Covers the write/read contract of `posts.cover` (group) and `posts.gallery` (repeater with a file sub-field),
 * the public projection and the export constraints. Media purge of group files lives in
 * seeds/test/integration/seed-repeater-media-purge.integration.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, TEST_PUBLISHABLE_KEY, UUID_V4_PATTERN, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const IMAGE_URL = 'http://localhost/api/media/cover.png'

/** The authenticated API returns every media URL with a short-lived grant; storage keeps the plain URL. */
const signed = (url: string) => expect.stringMatching(new RegExp(`^${url.replaceAll('.', '\\.')}\\?kid=[^&]+&exp=\\d+&sig=.+$`))

interface ValidationBody {
  type: string
  errors?: Array<{ field: string }>
}

describe('content slice — group fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { MEDIA_BUCKET: (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  async function countPosts(): Promise<number> {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM content_posts').first<{ n: number }>()
    return row?.n ?? 0
  }

  describe('POST /api/content/posts', () => {
    it('creates an entry with a complete cover and reads it back as an object', async () => {
      const response = await admin.post('/api/content/posts', {
        title: 'With cover',
        cover: { image: IMAGE_URL, alt: 'A cat', caption: 'Sleeping' },
      })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      expect(id).toMatch(UUID_V4_PATTERN)
      const read = await admin.get(`/api/content/posts/${id}`)
      const body = await read.json<{ data: { cover: { image: string; alt: string; caption: string } } }>()
      expect(body.data.cover).toEqual({ image: signed(IMAGE_URL), alt: 'A cat', caption: 'Sleeping' })
      const row = await env.DB.prepare('SELECT cover FROM content_posts WHERE id = ?').bind(id).first<{ cover: string }>()
      expect(JSON.parse(row!.cover)).toEqual({ image: IMAGE_URL, alt: 'A cat', caption: 'Sleeping' })
    })

    it('rejects a cover without alt with a 400 whose error points at cover.alt', async () => {
      const response = await admin.post('/api/content/posts', {
        title: 'Missing alt',
        cover: { image: IMAGE_URL },
      })

      expect(response.status).toBe(400)
      const body = await response.json<ValidationBody>()
      expect(body.type).toContain('content-validation-failed')
      expect(body.errors?.map(error => error.field)).toContain('cover.alt')
      expect(await countPosts()).toBe(0)
    })

    it('creates an entry without a cover and reads cover back as null', async () => {
      const response = await admin.post('/api/content/posts', { title: 'No cover' })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      const read = await admin.get(`/api/content/posts/${id}`)
      const body = await read.json<{ data: { cover: unknown } }>()
      expect(body.data.cover).toBeNull()
      const row = await env.DB.prepare('SELECT cover FROM content_posts WHERE id = ?').bind(id).first<{ cover: string | null }>()
      expect(row?.cover).toBeNull()
    })

    it('creates an entry whose gallery carries a file per item and reads the array of objects back', async () => {
      const gallery = [
        { image: 'http://localhost/api/media/one.png', alt: 'One' },
        { image: 'http://localhost/api/media/two.png' },
      ]

      const response = await admin.post('/api/content/posts', { title: 'Gallery', gallery })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      const read = await admin.get(`/api/content/posts/${id}`)
      const body = await read.json<{ data: { gallery: unknown[] } }>()
      expect(body.data.gallery).toEqual(gallery.map((item) => ({ _id: expect.any(String), ...item, image: signed(item.image) })))
      const row = await env.DB.prepare('SELECT gallery FROM content_posts WHERE id = ?').bind(id).first<{ gallery: string }>()
      expect(JSON.parse(row!.gallery)).toEqual(gallery.map((item) => ({ _id: expect.any(String), ...item })))
    })
  })

  describe('PUT /api/content/posts/:id', () => {
    it('clears the group with cover null and reads null back', async () => {
      const created = await admin.post('/api/content/posts', {
        title: 'To clear',
        cover: { image: IMAGE_URL, alt: 'A cat' },
      })
      const { id } = await created.json<{ id: string }>()

      const response = await admin.put(`/api/content/posts/${id}`, { title: 'To clear', cover: null })

      expect(response.status).toBe(200)
      const read = await admin.get(`/api/content/posts/${id}`)
      const body = await read.json<{ data: { cover: unknown } }>()
      expect(body.data.cover).toBeNull()
      const row = await env.DB.prepare('SELECT cover FROM content_posts WHERE id = ?').bind(id).first<{ cover: string | null }>()
      expect(row?.cover).toBeNull()
    })
  })

  describe('GET /api/v1/public/posts?id=', () => {
    it('returns cover as an object with named keys', async () => {
      const created = await admin.post('/api/content/posts', {
        title: 'Public cover',
        status: 'published',
        cover: { image: IMAGE_URL, alt: 'A cat' },
      })
      const { id } = await created.json<{ id: string }>()

      const publishable = harness.anonymous().withHeaders({ 'X-API-Key': TEST_PUBLISHABLE_KEY })

      const response = await publishable.get(`/api/v1/public/posts?id=${id}`)

      expect(response.status).toBe(200)
      const body = await response.json<{ data: { cover: { image: string; alt: string } } }>()
      expect(body.data.cover).toEqual({ image: IMAGE_URL, alt: 'A cat' })
    })
  })

  describe('GET /api/content/posts/export', () => {
    it('refuses csv with content-csv-requires-flat-seed naming the group', async () => {
      const response = await admin.get('/api/content/posts/export?format=csv')

      expect(response.status).toBe(400)
      const body = await response.json<ValidationBody>()
      expect(body.type).toContain('content-csv-requires-flat-seed')
      expect(body.errors?.map(error => error.field)).toContain('cover')
    })

    it('carries the cover through ndjson without loss', async () => {
      await admin.post('/api/content/posts', {
        title: 'Exported',
        cover: { image: IMAGE_URL, alt: 'A cat', caption: 'Sleeping' },
      })

      const response = await admin.get('/api/content/posts/export?format=ndjson')

      expect(response.status).toBe(200)
      const lines = (await response.text()).trim().split('\n').filter(Boolean)
      const exported = JSON.parse(lines.at(-1)!) as { title: string; cover: unknown }
      expect(exported.title).toBe('Exported')
      expect(exported.cover).toEqual({ image: IMAGE_URL, alt: 'A cat', caption: 'Sleeping' })
    })
  })
})
