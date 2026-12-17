// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Settings slice — `mediaExposure` of GET /api/settings/storage, integration tier (real D1).
 * Only the outbound request to the CDN is faked: it is the boundary of the probe.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const CDN = 'https://cdn.example.test'
const PRIVATE_KEY = 'media/private-id-card.pdf'
const PUBLIC_KEY = 'media/public-banner.png'

interface ExposureBody {
  mediaExposure: {
    state: 'exposed' | 'not_exposed' | 'unknown'
    reason: string
    probedKey: string | null
    cause: string | null
    remediation: string | null
  }
}

describe('settings slice — storage media exposure (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let probe: ReturnType<typeof vi.fn<typeof fetch>>

  async function signIn(cdnUrl: string | undefined): Promise<void> {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { MEDIA_BUCKET: env.MEDIA_BUCKET, ...(cdnUrl ? { MEDIA_CDN_URL: cdnUrl } : {}) },
      createApp: authProviders => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await harness.db.prepare('DELETE FROM media_objects').run()
    await harness.db.prepare('DELETE FROM media_public_references').run()
  }

  async function register(key: string, mimeType: string, createdAt: number): Promise<void> {
    await harness.db.prepare(
      'INSERT INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(key, key, mimeType, 10, CANONICAL_USERS.admin.id, createdAt).run()
  }

  async function makePublic(key: string): Promise<void> {
    await harness.db.prepare(
      "INSERT INTO media_public_references (object_key, scope, entry_id) VALUES (?, 'seed:posts', 'entry-1')"
    ).bind(key).run()
  }

  async function exposure(): Promise<ExposureBody['mediaExposure']> {
    const response = await admin.get('/api/settings/storage')
    expect(response.status).toBe(200)
    return (await response.json<ExposureBody>()).mediaExposure
  }

  beforeEach(() => {
    probe = vi.fn<typeof fetch>()
    vi.spyOn(globalThis, 'fetch').mockImplementation(probe)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('with MEDIA_CDN_URL set', () => {
    beforeEach(async () => {
      await signIn(CDN)
      await register(PRIVATE_KEY, 'application/pdf', 100)
    })

    it('reports exposed, with cause and remediation, when the bucket-direct URL of a private file answers 200', async () => {
      probe.mockResolvedValue(new Response(null, { status: 200, headers: { 'Content-Type': 'application/pdf' } }))

      const report = await exposure()

      expect(report.state).toBe('exposed')
      expect(report.probedKey).toBe(PRIVATE_KEY)
      expect(report.cause).toContain('bucket-direct URL')
      expect(report.remediation).toContain('Point the CDN origin at this Worker')
      const [url, init] = probe.mock.calls[0] ?? []
      expect(url).toBe(`${CDN}/${PRIVATE_KEY}`)
      expect(init?.method).toBe('HEAD')
      expect(init?.redirect).toBe('manual')
      expect(init?.signal).toBeInstanceOf(AbortSignal)
    })

    it('probes a private file, never the one a public field references', async () => {
      await register(PUBLIC_KEY, 'image/png', 200)
      await makePublic(PUBLIC_KEY)
      probe.mockResolvedValue(new Response(null, { status: 404 }))

      const report = await exposure()

      expect(report.probedKey).toBe(PRIVATE_KEY)
      expect(String(probe.mock.calls[0]?.[0])).toBe(`${CDN}/${PRIVATE_KEY}`)
    })

    it.each([401, 403, 404])('reports not_exposed when the private file answers %i', async (status) => {
      probe.mockResolvedValue(new Response(null, { status }))

      const report = await exposure()

      expect(report).toMatchObject({ state: 'not_exposed', probedKey: PRIVATE_KEY, cause: null, remediation: null })
    })

    it.each([301, 429, 500, 503])('reports unknown when the probe answers %i', async (status) => {
      probe.mockResolvedValue(new Response(null, { status }))

      expect((await exposure()).state).toBe('unknown')
    })

    it('reports unknown when the request fails or times out', async () => {
      probe.mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'))

      expect(await exposure()).toMatchObject({ state: 'unknown', reason: 'probe-inconclusive', probedKey: PRIVATE_KEY })
    })

    it('reports unknown when a web page answers for a file that is not one', async () => {
      probe.mockResolvedValue(new Response(null, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }))

      expect((await exposure()).state).toBe('unknown')
    })

    it('reports unknown without probing when every registered file is public', async () => {
      await makePublic(PRIVATE_KEY)

      expect(await exposure()).toMatchObject({ state: 'unknown', reason: 'no-private-file', probedKey: null })
      expect(probe).not.toHaveBeenCalled()
    })
  })

  it('reports unknown without probing when no CDN is configured', async () => {
    await signIn(undefined)
    await register(PRIVATE_KEY, 'application/pdf', 100)

    expect(await exposure()).toMatchObject({ state: 'unknown', reason: 'no-cdn', probedKey: null })
    expect(probe).not.toHaveBeenCalled()
  })

  it('reports unknown without probing when MEDIA_CDN_URL is not an http(s) URL', async () => {
    await signIn('not a url')
    await register(PRIVATE_KEY, 'application/pdf', 100)

    expect(await exposure()).toMatchObject({ state: 'unknown', reason: 'invalid-cdn-url' })
    expect(probe).not.toHaveBeenCalled()
  })
})
