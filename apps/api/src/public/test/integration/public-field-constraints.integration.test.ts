// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public API — `policies.unique`, `default` and `requiredOnCreate` on the add and edit routes, integration tier.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import type { Seed } from '@beechcms/core'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const signupSeed: Seed = {
  slug: 'signups',
  label: 'Signups',
  displayNameAlias: 'name',
  allowPublicRead: true,
  allowPublicPost: true,
  allowPublicEdit: true,
  branches: [
    { id: 'br_01', alias: 'name', label: 'Name', type: 'text' },
    { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { unique: true } },
    { id: 'br_03', alias: 'source', label: 'Source', type: 'text', default: 'web', requiredOnCreate: true },
  ],
}

describe('public API — field constraints (real D1)', () => {
  let harness: TestHarness
  let client: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [signupSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    client = harness.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY })
  })

  async function add(name: string, email: string): Promise<Response> {
    return client.post('/api/v1/public/signups/add', { data: { name, email } })
  }

  it('a second submission of a unique value receives 409 and stores nothing', async () => {
    expect((await add('first', 'a@example.com')).status).toBe(201)

    const response = await add('second', 'a@example.com')

    expect(response.status).toBe(409)
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_signups').first<{ n: number }>()
    expect(row?.n).toBe(1)
  })

  it('a submission that omits a defaulted field stores the default', async () => {
    const response = await add('first', 'a@example.com')

    expect(response.status).toBe(201)
    const row = await harness.db.prepare('SELECT source FROM content_signups').first<{ source: string }>()
    expect(row?.source).toBe('web')
  })

  it('an edit that takes a used value receives 409 and leaves the entry alone', async () => {
    await add('first', 'a@example.com')
    const { id } = await (await add('second', 'b@example.com')).json<{ id: string }>()

    const response = await client.put(`/api/v1/public/signups/edit/${id}`, { data: { email: 'a@example.com' } })

    expect(response.status).toBe(409)
    const row = await harness.db.prepare('SELECT email FROM content_signups WHERE id = ?').bind(id).first<{ email: string }>()
    expect(row?.email).toBe('b@example.com')
  })

  it('an edit that clears a field required on create receives 400 naming the field and keeps the value', async () => {
    const { id } = await (await add('first', 'a@example.com')).json<{ id: string }>()

    const response = await client.put(`/api/v1/public/signups/edit/${id}`, { data: { source: null } })

    // `source` is not requiredOnUpdate: only its NOT NULL column refused the write, as a 500.
    expect(response.status).toBe(400)
    const body = await response.json<{ errors?: { field: string }[] }>()
    expect(body.errors?.map((issue) => issue.field)).toEqual(['source'])
    const row = await harness.db.prepare('SELECT source FROM content_signups WHERE id = ?').bind(id).first<{ source: string }>()
    expect(row?.source).toBe('web')
  })
})
