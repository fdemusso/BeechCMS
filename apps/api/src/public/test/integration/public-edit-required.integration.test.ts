// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — required fields on edit, integration tier. `requiredOnUpdate` binds a public edit only for the
 * fields that route accepts: a field it refuses keeps its stored value. Real D1 through the harness.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const noteSeed = defineSeed({
  slug: 'edit_notes',
  label: 'Note',
  displayNameAlias: 'title',
  allowPublicRead: true,
  allowPublicEdit: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, requiredOnUpdate: true, policies: { public: true } },
    { id: 'br_02', alias: 'body', label: 'Body', type: 'text', policies: { public: true } },
    { id: 'br_03', alias: 'owner', label: 'Owner', type: 'text', requiredOnUpdate: true, policies: { classification: 'confidential' } },
    { id: 'br_04', alias: 'review_note', label: 'Review note', type: 'text', requiredOnUpdate: true, policies: { classification: 'internal' } },
    { id: 'br_05', alias: 'locked', label: 'Locked', type: 'text', requiredOnUpdate: true, policies: { public: true, publicEdit: false } },
  ],
})

describe('public slice — required fields on edit (real D1)', () => {
  let harness: TestHarness
  let secretClient: TestClient
  let id: string

  const storedRow = () => harness.db.prepare('SELECT title, body, locked FROM content_edit_notes WHERE id = ?').bind(id).first<{ title: string; body: string | null; locked: string }>()

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [noteSeed],
      env: { PRIVACY_MASTER_KEY: 'edit-required-suite-master-key-0123456789abcdef' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    const admin = await harness.asUser('admin')
    const created = await admin.post('/api/content/edit_notes', { title: 'First', owner: 'Ada', review_note: 'ok', locked: 'kept', status: 'published' })
    id = (await created.json<{ id: string }>()).id
    secretClient = harness.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY })
  })

  it('accepts an edit that leaves out required fields the route refuses, and keeps their stored values', async () => {
    const response = await secretClient.put(`/api/v1/public/edit_notes/edit/${id}`, { data: { title: 'Edited' } })

    expect(response.status).toBe(200)
    expect(await storedRow()).toMatchObject({ title: 'Edited', locked: 'kept' })
  })

  it('still requires a required field the route accepts', async () => {
    const response = await secretClient.put(`/api/v1/public/edit_notes/edit/${id}`, { data: { body: 'Text' } })

    expect(response.status).toBe(400)
    const refused = (await response.json<{ errors: Array<{ field: string }> }>()).errors.map((error) => error.field)
    expect(refused).toContain('title')
    expect(refused).not.toContain('owner')
    expect((await storedRow())?.body).toBeNull()
  })
})
