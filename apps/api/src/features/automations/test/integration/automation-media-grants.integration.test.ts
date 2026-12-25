// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Automations slice — files in outgoing webhooks and emails, integration tier (real D1, real R2 through Miniflare).
 * A payload leaves the API and cannot be refreshed, so a file that only a grant can open (a field hidden from the
 * public API) must reach the receiver with a grant that works anonymously, and that stops working after the
 * documented maximum lifetime. Stored content keeps the bare URL.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { MEDIA_GRANT_MAX_TTL_SECONDS } from '@beechcms/core'
import { verifyWebhookSignature } from '@beechcms/core/webhook-crypto'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { MEDIA_URL_WINDOW_SECONDS } from '../../../../shared/services/media/hmac-media-url-signer'

const PNG_1X1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
const WEBHOOK_URL = 'https://receiver.example.com/hook'
const WEBHOOK_SECRET = 'webhook-test-secret'
const MAX_LIFETIME_MS = (MEDIA_GRANT_MAX_TTL_SECONDS + MEDIA_URL_WINDOW_SECONDS) * 1000

interface Delivery { body: string; signature: string | null }

describe('automations slice — media in outgoing payloads (real D1, real R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  let visitor: TestClient
  let webhooks: Delivery[]
  let emails: string[]
  let slug = ''
  let seedCount = 0

  beforeEach(async () => {
    __resetSeedRegistryCache()
    slug = `hr_files_${++seedCount}`
    webhooks = []
    emails = []
    const realFetch = globalThis.fetch.bind(globalThis)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (url === WEBHOOK_URL) {
        webhooks.push({ body: String(init?.body), signature: new Headers(init?.headers).get('X-BeechCMS-Signature') })
        return new Response('ok')
      }
      if (url.startsWith('https://api.resend.com')) {
        emails.push((JSON.parse(String(init?.body)) as { html: string }).html)
        return new Response('{"id":"mail-1"}', { headers: { 'Content-Type': 'application/json' } })
      }
      return realFetch(input, init)
    })
    harness = await createTestHarness({
      db: env.DB,
      env: {
        MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET,
        WEBHOOK_SECRET,
        EMAIL_API_KEY: 'test-key',
      },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM automations').run()
    admin = await harness.asUser('admin')
    visitor = harness.anonymous()
  })

  afterEach(() => vi.restoreAllMocks())

  /** An entry whose only file sits in a field hidden from the public API, with one automation on create. */
  async function createEntryWithPrivateFile(action: Record<string, unknown>): Promise<{ key: string; url: string }> {
    const seed = await admin.post('/api/seeds', {
      slug,
      label: 'HR files',
      allowPublicRead: true,
      branches: [
        { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
        { alias: 'id_document', label: 'ID document', type: 'file', policies: { classification: 'internal' } },
      ],
    })
    expect(seed.status).toBe(201)
    const automation = await admin.post('/api/automations', { seed_slug: slug, name: 'on-create', triggers: [{ event: 'create' }], actions: [action] })
    expect(automation.status).toBe(201)

    const form = new FormData()
    form.set('file', new File([PNG_1X1], 'passport.png', { type: 'image/png' }))
    const uploaded = await (await admin.request('/api/upload', { method: 'POST', body: form })).json<{ url: string; key: string }>()
    const created = await admin.post(`/api/content/${slug}`, { title: 'Jane', slug: 'jane', id_document: uploaded.url })
    expect(created.status).toBe(201)
    return uploaded
  }

  function mediaPathOf(text: string): string {
    const match = /\/api\/media\/[^"\<>\s]+/.exec(text.replace(/&amp;/g, '&'))
    expect(match, text).not.toBeNull()
    return match![0]
  }

  it('a webhook carries a URL for a private file that serves anonymously, signed over the granted body', async () => {
    const { key } = await createEntryWithPrivateFile({ type: 'webhook', url: WEBHOOK_URL, body_template: '{"file":"{{this.id_document}}"}' })
    await vi.waitFor(() => expect(webhooks).toHaveLength(1))
    const delivery = webhooks[0]
    const path = mediaPathOf(delivery.body)

    expect(path).toContain('sig=')
    expect((await visitor.get(`/api/media/${key}`)).status).toBe(404)
    const served = await visitor.get(path)
    expect(served.status).toBe(200)
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG_1X1)
    expect(await verifyWebhookSignature(delivery.body, delivery.signature ?? '', WEBHOOK_SECRET, { nowSeconds: harness.clock.nowSeconds() })).toBe(true)
  })

  it('an automation email carries a URL for a private file that serves anonymously', async () => {
    await createEntryWithPrivateFile({
      type: 'send_mail',
      to: 'hr@example.com',
      subject_template: 'New file',
      body_template: '<a href="{{this.id_document}}">file</a>',
    })
    await vi.waitFor(() => expect(emails).toHaveLength(1))
    const path = mediaPathOf(emails[0])

    expect(emails[0]).toContain('&amp;sig=')
    expect((await visitor.get(path)).status).toBe(200)
  })

  it('the delivered URL stops working once the maximum grant lifetime has passed', async () => {
    await createEntryWithPrivateFile({ type: 'webhook', url: WEBHOOK_URL, body_template: '{"file":"{{this.id_document}}"}' })
    await vi.waitFor(() => expect(webhooks).toHaveLength(1))
    const path = mediaPathOf(webhooks[0].body)

    harness.clock.advance(MEDIA_GRANT_MAX_TTL_SECONDS * 1000 - 1000)
    expect((await visitor.get(path)).status).toBe(200)
    harness.clock.advance(MAX_LIFETIME_MS)

    expect((await visitor.get(path)).status).toBe(404)
  })

  it('stored content keeps the bare URL', async () => {
    const { url } = await createEntryWithPrivateFile({ type: 'webhook', url: WEBHOOK_URL, body_template: '{"file":"{{this.id_document}}"}' })
    await vi.waitFor(() => expect(webhooks).toHaveLength(1))

    const row = await harness.db.prepare(`SELECT id_document FROM content_${slug}`).first<{ id_document: string }>()

    // The upload response carries a grant (authenticated API); what is stored is the bare URL.
    expect(row?.id_document).toBe(url.split('?')[0])
  })
})
