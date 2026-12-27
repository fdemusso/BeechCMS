// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier. What an anonymous submission may carry: a bounded body, a bounded number
 * of attachments, and no reference to a file already stored in BeechCMS.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, generateTimeTrapToken } from '@beechcms/core'
import { CANONICAL_USERS, createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const TIME_TRAP_SECRET = 'submission-limits-time-trap-secret-0123456789'
const MEDIA_KEY = '1700000000-abcd1234-contract.pdf'
const MEDIA_URL = `http://localhost:8787/api/media/${MEDIA_KEY}`
const PNG = 'data:image/png;base64,iVBORw0KGgoAAA=='
const ADD_PATH = '/api/v1/public/limit_forms/add'

const formSeed = defineSeed({
  slug: 'limit_forms',
  label: 'Limit Form',
  displayNameAlias: 'title',
  allowPublicRead: true,
  allowPublicPost: true,
  defaultPublicStatus: 'published',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } },
    { id: 'br_02', alias: 'doc', label: 'Doc', type: 'file', policies: { public: true } },
    { id: 'br_03', alias: 'notes', label: 'Notes', type: 'json', policies: { public: true } },
  ],
})

describe('public slice — submission limits (real D1)', () => {
  let harness: TestHarness
  let visitor: TestClient
  let token: string

  beforeEach(async () => {
    __resetSeedRegistryCache()
    const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
    harness = await createTestHarness({
      db: env.DB,
      seeds: [formSeed],
      env: { PUBLIC_TIME_TRAP_SECRET: TIME_TRAP_SECRET, MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM public_time_trap_tokens').run()
    await bucket.put(MEDIA_KEY, '%PDF-1.4 private', { httpMetadata: { contentType: 'application/pdf' } })
    await harness.db
      .prepare('INSERT OR REPLACE INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by) VALUES (?, ?, ?, ?, ?)')
      .bind(MEDIA_KEY, 'contract.pdf', 'application/pdf', 16, CANONICAL_USERS.admin.id)
      .run()
    visitor = harness.anonymous()
    // The time trap refuses a token younger than 1.5 s, and the harness clock only moves when told to.
    token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 3)
  })

  async function countEntries(): Promise<number | undefined> {
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_limit_forms').first<{ n: number }>()
    return row?.n
  }

  it.each([
    ['a file field', { doc: MEDIA_URL }],
    ['a nested json value', { notes: { cover: [MEDIA_URL] } }],
  ])('refuses an anonymous reference to a stored file in %s and keeps the file private', async (_label, fields) => {
    const response = await visitor.post(ADD_PATH, { data: { title: 'A', ...fields }, _timeTrapToken: token })

    expect(response.status).toBe(422)
    const body = await response.json<{ type: string }>()
    expect(body.type).toContain('media-reference-not-allowed')
    expect(await countEntries()).toBe(0)
    expect((await visitor.get(`/api/media/${MEDIA_KEY}`)).status).toBe(404)
  })

  it('accepts the same reference from a secret-key write', async () => {
    const trusted = visitor.withHeaders({ 'X-API-Key': TEST_SECRET_KEY })

    const response = await trusted.post(ADD_PATH, { data: { title: 'A', doc: MEDIA_URL } })

    expect(response.status).toBe(201)
    expect(await countEntries()).toBe(1)
  })

  it('refuses a body over 10 MiB with 413 and stores nothing', async () => {
    const attachments = [{ filename: 'big.png', mimeType: 'image/png', data: 'A'.repeat(10 * 1024 * 1024) }]

    const response = await visitor.post(ADD_PATH, { data: { title: 'A' }, attachments, _timeTrapToken: token })

    expect(response.status).toBe(413)
    const body = await response.json<{ type: string }>()
    expect(body.type).toContain('request-body-too-large')
    expect(await countEntries()).toBe(0)
  })

  it('refuses a sixth attachment with 413 and stores nothing', async () => {
    const attachments = Array.from({ length: 6 }, (_, index) => ({ filename: `${index}.png`, mimeType: 'image/png', data: PNG }))

    const response = await visitor.post(ADD_PATH, { data: { title: 'A' }, attachments, _timeTrapToken: token })

    expect(response.status).toBe(413)
    const body = await response.json<{ type: string }>()
    expect(body.type).toContain('too-many-attachments')
    expect(await countEntries()).toBe(0)
  })
})
