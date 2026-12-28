// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier.
 * A stored value the key cannot open: the admin API says which entry and field, the public API says nothing.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { TEST_SECRET_KEY } from '../../../../../test/fixtures'

const SLUG = 'unreadable_notes'
const LIVE = `content_${SLUG}`
const DRAFTS = `${LIVE}_drafts`

const seed = defineSeed({
  slug: SLUG, label: 'Notes', displayNameAlias: 'title', allowDrafts: true, allowPublicRead: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'secret', label: 'Secret', type: 'text', policies: { classification: 'confidential' } },
  ],
})

interface Problem { type: string; detail: string; errors?: { field: string }[] }

describe('content slice — unreadable stored values (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let id: string

  beforeEach(async () => {
    for (const table of [`fts_${SLUG}`, DRAFTS, LIVE]) {
      await env.DB.prepare(`DROP TABLE IF EXISTS ${table}`).run()
    }
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [seed],
      env: { PRIVACY_MASTER_KEY: 'unreadable-integration-master-key' },
      createApp: authProviders => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    const created = await admin.post(`/api/content/${SLUG}`, { title: 'Note', secret: 'hidden' })
    expect(created.status).toBe(201) // precondition
    id = (await created.json<{ id: string }>()).id
  })

  async function corrupt(table: string): Promise<void> {
    const key = table === DRAFTS ? 'entry_id' : 'id'
    await env.DB.prepare(`UPDATE ${table} SET secret = 'v1:not-a-ciphertext' WHERE ${key} = ?`).bind(id).run()
  }

  async function expectNamed(response: Response): Promise<void> {
    expect(response.status).toBe(500)
    const problem = await response.json<Problem>()
    expect(problem.type).toContain('content-unreadable-field')
    expect(problem.errors).toMatchObject([{ field: 'secret' }])
    expect(problem.detail).toContain(id)
    expect(problem.detail).toContain(SLUG)
  }

  it.each([
    ['the entry', () => `/api/content/${SLUG}/${id}`],
    ['the list', () => `/api/content/${SLUG}`],
  ])('names the entry and field when %s is read', async (_case, path) => {
    await corrupt(LIVE)

    const response = await admin.get(path())

    await expectNamed(response)
  })

  it('names them when the pending draft cannot be read', async () => {
    expect((await admin.put(`/api/content/${SLUG}/${id}/draft`, { secret: 'drafted' })).status).toBe(200) // precondition
    await corrupt(DRAFTS)

    const response = await admin.get(`/api/content/${SLUG}/${id}/draft`)

    await expectNamed(response)
  })

  it('names them when a trashed entry cannot be listed', async () => {
    expect((await admin.delete(`/api/content/${SLUG}/${id}`)).status).toBe(200) // precondition
    await corrupt(LIVE)

    const response = await admin.get(`/api/content/${SLUG}/trash`)

    await expectNamed(response)
  })

  it('does not blame the stored value when the worker has no key', async () => {
    const keyless = await harness.asUser('admin', { env: { PRIVACY_MASTER_KEY: undefined } })

    const response = await keyless.get(`/api/content/${SLUG}/${id}`)

    expect(response.status).toBe(500)
    expect((await response.json<Problem>()).type).not.toContain('content-unreadable-field')
  })

  it('tells a public caller nothing about the entry or the field', async () => {
    await corrupt(LIVE)

    const response = await harness.app.request(
      `/api/v1/public/${SLUG}?id=${id}`,
      { headers: { 'X-API-Key': TEST_SECRET_KEY } },
      { ...harness.env, ENV: 'production' },
    )

    expect(response.status).toBe(500)
    expect(await response.text()).not.toMatch(/content-unreadable-field|secret|Unreadable/)
  })
})
