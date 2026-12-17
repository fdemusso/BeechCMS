// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Upload slice — rotating the media signing keys, integration tier (real D1, real R2 through Miniflare).
 * `MEDIA_SIGNING_KEYS` lets the grant key change on its own: a grant keeps working while its key is configured,
 * stops the moment the key is removed, and the sessions (signed with `JWT_SECRET`) are never touched.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const PNG_1X1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
const OLD_KEY = 'old:old-signing-secret-0123456789'
const NEW_KEY = 'new:new-signing-secret-0123456789'

interface UploadBody { url: string; key: string }
interface EntryBody { id: string; data: { id_document?: string | null } }

describe('upload slice — media signing key rotation integration (real D1, real R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  let visitor: TestClient
  let slug: string
  let seedCount = 0

  /** A deploy: the worker restarts with a new `MEDIA_SIGNING_KEYS`; the database and the sessions stay. */
  function deployWithKeys(keys: string | undefined): void {
    if (keys === undefined) delete harness.env.MEDIA_SIGNING_KEYS
    else harness.env.MEDIA_SIGNING_KEYS = keys
  }

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET, MEDIA_SIGNING_KEYS: OLD_KEY },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    slug = `rotation_docs_${++seedCount}`
    admin = await harness.asUser('admin')
    visitor = harness.anonymous()
  })

  /** A private file and the grant the authenticated API hands out for it under the current keys. */
  async function privateFileWithGrant(): Promise<{ key: string; id: string; grant: string }> {
    const seed = await admin.post('/api/seeds', {
      slug,
      label: 'Rotation docs',
      branches: [
        { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
        { alias: 'id_document', label: 'ID document', type: 'file' },
      ],
    })
    expect(seed.status).toBe(201)
    const form = new FormData()
    form.set('file', new File([PNG_1X1], 'passport.png', { type: 'image/png' }))
    const upload = await (await admin.request('/api/upload', { method: 'POST', body: form })).json<UploadBody>()
    const created = await (await admin.post(`/api/content/${slug}`, { title: 'Jane', slug: 'jane', id_document: upload.url })).json<EntryBody>()
    return { key: upload.key, id: created.id, grant: await currentGrant(created.id) }
  }

  /** The grant the authenticated API hands out for the file of an entry under the current keys. */
  async function currentGrant(id: string): Promise<string> {
    const read = await (await admin.get(`/api/content/${slug}/${id}`)).json<EntryBody>()
    const url = new URL(read.data.id_document ?? '', 'http://localhost')
    return `${url.pathname}${url.search}`
  }

  it('mints grants that name the first key', async () => {
    const { grant } = await privateFileWithGrant()

    expect(new URL(grant, 'http://localhost').searchParams.get('kid')).toBe('old')
  })

  it('a grant signed with an old key keeps working after a new key is added in front', async () => {
    const { id, grant } = await privateFileWithGrant()

    deployWithKeys(`${NEW_KEY},${OLD_KEY}`)
    const response = await visitor.get(grant)

    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG_1X1)
    // New grants are signed with the new first key.
    expect(new URL(await currentGrant(id), 'http://localhost').searchParams.get('kid')).toBe('new')
  })

  it('a grant stops working once its key is removed, and sessions are untouched', async () => {
    const { grant } = await privateFileWithGrant()
    deployWithKeys(`${NEW_KEY},${OLD_KEY}`)
    expect((await visitor.get(grant)).status).toBe(200)

    deployWithKeys(NEW_KEY)
    const response = await visitor.get(grant)

    expect(response.status).toBe(404)
    expect((await admin.get(`/api/content/${slug}`)).status).toBe(200)
  })

  it('a grant whose key id was tampered with is refused', async () => {
    const { grant } = await privateFileWithGrant()
    deployWithKeys(`${NEW_KEY},${OLD_KEY}`)
    const forged = new URL(grant, 'http://localhost')
    forged.searchParams.set('kid', 'new')

    const response = await visitor.get(`${forged.pathname}${forged.search}`)

    expect(response.status).toBe(404)
  })

  it('without MEDIA_SIGNING_KEYS the grants use the default key derived from JWT_SECRET', async () => {
    deployWithKeys(undefined)
    const { grant } = await privateFileWithGrant()

    expect(new URL(grant, 'http://localhost').searchParams.get('kid')).toBe('default')
    expect((await visitor.get(grant)).status).toBe(200)
  })
})
