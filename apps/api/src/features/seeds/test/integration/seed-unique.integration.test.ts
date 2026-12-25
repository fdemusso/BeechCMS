// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Seeds slice — switching `policies.unique` on and off on a seed that already has entries, integration tier.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

describe('seeds slice — unique fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // D1 is isolated per test file, not per test: a table left over keeps the previous test's rows and indexes.
    for (const statement of ['DROP TABLE IF EXISTS fts_parts', 'DROP TABLE IF EXISTS vector_parts', 'DROP TABLE IF EXISTS content_parts']) {
      await env.DB.prepare(statement).run()
    }
    await env.DB.prepare("DELETE FROM seeds WHERE slug = 'parts'").run()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  function candidate(unique: boolean) {
    return {
      label: 'Parts',
      displayNameAlias: 'name',
      branches: [
        { id: 'br_01', alias: 'name', label: 'Name', type: 'text' },
        { id: 'br_02', alias: 'sku', label: 'SKU', type: 'text', ...(unique ? { policies: { unique: true } } : {}) },
      ],
    }
  }

  async function apply(unique: boolean): Promise<Response> {
    const expectedVersion = Number((await admin.get('/api/seeds')).headers.get('X-Schema-Version'))
    return admin.post('/api/seeds/parts/mcp-apply', { expectedVersion, candidate: candidate(unique) })
  }

  describe('POST /api/seeds/:slug/mcp-apply', () => {
    it('making a field unique over duplicate values receives 422 naming it and keeps the old definition', async () => {
      expect((await apply(false)).status).toBe(200)
      await admin.post('/api/content/parts', { name: 'first', sku: 'X1' })
      await admin.post('/api/content/parts', { name: 'second', sku: 'X1' })

      const response = await apply(true)

      expect(response.status).toBe(422)
      const body = await response.json<{ type: string; errors?: { field: string }[] }>()
      expect(body.type).toContain('unique-violates-existing-data')
      expect(body.errors?.map(e => e.field)).toEqual(['sku'])
      const stored = await (await admin.get('/api/seeds/parts')).json<{ definition: { branches: { policies?: { unique?: boolean } }[] } }>()
      expect(stored.definition.branches[1].policies?.unique).toBeUndefined()
    })

    it('removing unique lets the value be stored twice', async () => {
      expect((await apply(true)).status).toBe(200)
      await admin.post('/api/content/parts', { name: 'first', sku: 'X1' })
      expect((await apply(false)).status).toBe(200)

      const response = await admin.post('/api/content/parts', { name: 'second', sku: 'X1' })

      expect(response.status).toBe(201)
    })
  })
})
