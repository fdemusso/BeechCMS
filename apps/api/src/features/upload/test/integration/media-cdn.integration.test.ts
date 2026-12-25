// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Upload slice — media behind a CDN, integration tier (real D1, real R2 through Miniflare).
 * With `MEDIA_CDN_URL` set the CDN fronts the Worker route, so the Worker keeps deciding who reads a file:
 * the URLs the API hands out keep the `/api/media/` path on the CDN origin, and grants follow them.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const CDN = 'https://cdn.example.test'
const PNG_1X1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

interface UploadBody { url: string; key: string }
interface EntryBody { id: string; data: { image?: string | null; id_document?: string | null } }

describe('upload slice — media behind a CDN integration (real D1, real R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  let visitor: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET, MEDIA_CDN_URL: CDN },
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

  async function createApplicationsSeed(slug: string): Promise<void> {
    const response = await admin.post('/api/seeds', {
      slug,
      label: slug,
      branches: [
        { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
        { alias: 'id_document', label: 'ID document', type: 'file' },
      ],
    })
    expect(response.status).toBe(201)
  }

  function pathOf(url: URL): string {
    return `${url.pathname}${url.search}`
  }

  it('hands out upload URLs on the CDN origin that keep the Worker media path', async () => {
    const file = await upload('cover.png')

    // The upload response is a JSON body of the authenticated API, so the URL carries a grant too.
    const url = new URL(file.url)
    expect(`${url.origin}${url.pathname}`).toBe(`${CDN}/api/media/${file.key}`)
  })

  it('a private file behind the CDN is 404 without a grant and served privately with the one the API returns', async () => {
    await createApplicationsSeed('cdn_apps')
    const file = await upload('passport.png')
    const created = await (await admin.post('/api/content/cdn_apps', { title: 'Jane', slug: 'jane', id_document: file.url })).json<EntryBody>()

    const read = await (await admin.get(`/api/content/cdn_apps/${created.id}`)).json<EntryBody>()
    const granted = new URL(read.data.id_document ?? '')
    const withoutGrant = await visitor.get(`/api/media/${file.key}`)
    const withGrant = await visitor.get(pathOf(granted))

    expect(granted.origin).toBe(CDN)
    expect(granted.searchParams.has('sig')).toBe(true)
    expect(withoutGrant.status).toBe(404)
    expect(withGrant.status).toBe(200)
    expect(withGrant.headers.get('Cache-Control')).toMatch(/^private, max-age=\d+$/)
  })

  it('a granted CDN URL saved back is stored without the grant', async () => {
    await createApplicationsSeed('cdn_roundtrip')
    const file = await upload('passport.png')
    const created = await (await admin.post('/api/content/cdn_roundtrip', { title: 'Jane', slug: 'jane', id_document: file.url })).json<EntryBody>()
    const read = await (await admin.get(`/api/content/cdn_roundtrip/${created.id}`)).json<EntryBody>()
    expect(read.data.id_document).toContain('sig=')

    const saved = await admin.put(`/api/content/cdn_roundtrip/${created.id}`, { title: 'Jane', slug: 'jane', id_document: read.data.id_document })
    expect(saved.status).toBe(200)

    const row = await env.DB.prepare('SELECT * FROM content_cdn_roundtrip').first<Record<string, unknown>>()
    expect(JSON.stringify(row)).toContain(`${CDN}/api/media/${file.key}`)
    expect(JSON.stringify(row)).not.toContain('sig=')
  })

  it('a file used in a public field through its CDN URL is public under its real key', async () => {
    const file = await upload('cover.png')
    const post = await admin.post('/api/content/posts', { title: 'With image', slug: 'with-image', status: 'published', image: file.url })
    expect(post.status).toBe(201)

    const response = await visitor.get(`/api/media/${file.key}`)

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
  })
})
