// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — `policies.unique`, `default` and `textOptions`, integration tier. The seed is created
 * through the seeds API so the unique index under test is the one the engine really emits.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

interface Problem {
  type: string
  errors?: { field: string }[]
}

describe('content slice — field constraints (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // D1 is isolated per test file, not per test: a table left over keeps the previous test's rows and indexes.
    for (const statement of ['DROP TABLE IF EXISTS fts_vehicles', 'DROP TABLE IF EXISTS vector_vehicles', 'DROP TABLE IF EXISTS content_vehicles']) {
      await env.DB.prepare(statement).run()
    }
    await env.DB.prepare("DELETE FROM seeds WHERE slug = 'vehicles'").run()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
      // The confidential unique field needs a key for its ciphertext and blind index.
      env: { PRIVACY_MASTER_KEY: 'test-master-key-32-chars-minimum-1234567890' },
    })
    admin = await harness.asUser('admin')
    const seeded = await admin.post('/api/seeds', {
      slug: 'vehicles',
      label: 'Vehicles',
      allowDrafts: true,
      displayNameAlias: 'name',
      branches: [
        { id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true },
        {
          id: 'br_02', alias: 'plate', label: 'Plate', type: 'text',
          textOptions: { pattern: '[A-Z]{2}[0-9]{3}[A-Z]{2}' }, policies: { unique: true },
        },
        { id: 'br_03', alias: 'tax_id', label: 'Tax id', type: 'text', policies: { classification: 'confidential', unique: true } },
        { id: 'br_04', alias: 'stored', label: 'Stored', type: 'boolean', default: true, requiredOnCreate: true },
      ],
    })
    expect(seeded.status).toBe(201)
  })

  async function countRows(): Promise<number> {
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_vehicles').first<{ n: number }>()
    return row?.n ?? 0
  }

  async function createVehicle(body: Record<string, unknown>): Promise<string> {
    const response = await admin.post('/api/content/vehicles', body)
    expect(response.status).toBe(201)
    return (await response.json<{ id: string }>()).id
  }

  it('PUT /api/content/:slug/:id refuses to clear a field required on create with 400 and keeps the value', async () => {
    const id = await createVehicle({ name: 'first' })

    const response = await admin.put(`/api/content/vehicles/${id}`, { name: null })

    expect(response.status).toBe(400)
    const body = await response.json<Problem>()
    expect(body.errors?.map((issue) => issue.field)).toEqual(['name'])
    const row = await harness.db.prepare('SELECT name FROM content_vehicles WHERE id = ?').bind(id).first<{ name: string }>()
    expect(row?.name).toBe('first')
  })

  describe('POST /api/content/:slug', () => {
    it('a second entry with the same unique value receives 409 naming the field and stores nothing', async () => {
      await createVehicle({ name: 'first', plate: 'AB123CD' })

      const response = await admin.post('/api/content/vehicles', { name: 'second', plate: 'AB123CD' })

      expect(response.status).toBe(409)
      const body = await response.json<Problem>()
      expect(body.type).toContain('content-unique-conflict')
      expect(body.errors?.map(e => e.field)).toEqual(['plate'])
      expect(await countRows()).toBe(1)
    })

    it('an encrypted unique value is rejected the second time although the ciphertexts differ', async () => {
      await createVehicle({ name: 'first', tax_id: 'RSSMRA80A01H501U' })

      const response = await admin.post('/api/content/vehicles', { name: 'second', tax_id: 'RSSMRA80A01H501U' })

      expect(response.status).toBe(409)
      expect((await response.json<Problem>()).errors?.map(e => e.field)).toEqual(['tax_id'])
      expect(await countRows()).toBe(1)
    })

    it('two entries leaving a unique field empty are both stored', async () => {
      await createVehicle({ name: 'first', plate: '' })

      await createVehicle({ name: 'second', plate: '' })

      expect(await countRows()).toBe(2)
    })

    it('a create that omits a defaulted field stores the default', async () => {
      const id = await createVehicle({ name: 'first' })

      const row = await harness.db.prepare('SELECT stored FROM content_vehicles WHERE id = ?').bind(id).first<{ stored: number }>()

      expect(row?.stored).toBe(1)
    })

    it('an explicit value wins over the default', async () => {
      const id = await createVehicle({ name: 'first', stored: false })

      const row = await harness.db.prepare('SELECT stored FROM content_vehicles WHERE id = ?').bind(id).first<{ stored: number }>()

      expect(row?.stored).toBe(0)
    })

    it('a value that does not match the pattern receives 400 on that field and stores nothing', async () => {
      const response = await admin.post('/api/content/vehicles', { name: 'first', plate: 'AB123CDE' })

      expect(response.status).toBe(400)
      // A failed parse also reports the payload as a whole (`data`), as for every other validation error.
      expect((await response.json<Problem>()).errors?.map(e => e.field)).toContain('plate')
      expect(await countRows()).toBe(0)
    })
  })

  describe('other write paths', () => {
    async function plateOf(id: string): Promise<string | null | undefined> {
      const row = await harness.db.prepare('SELECT plate FROM content_vehicles WHERE id = ?').bind(id).first<{ plate: string | null }>()
      return row?.plate
    }

    it('publishing a draft that takes a used value receives 409 and leaves the live entry alone', async () => {
      await createVehicle({ name: 'first', plate: 'AB123CD' })
      const id = await createVehicle({ name: 'second', plate: 'EF456GH' })
      expect((await admin.put(`/api/content/vehicles/${id}/draft`, { plate: 'AB123CD' })).status).toBe(200)

      const response = await admin.post(`/api/content/vehicles/${id}/draft/publish`, {})

      expect(response.status).toBe(409)
      expect(await plateOf(id)).toBe('EF456GH')
    })

    it('a bulk edit reports the colliding entry with a 409 problem and leaves it unchanged', async () => {
      await createVehicle({ name: 'first', plate: 'AB123CD' })
      const id = await createVehicle({ name: 'second', plate: 'EF456GH' })

      const response = await admin.patch('/api/content/vehicles/bulk', { ids: [id], fields: { plate: 'AB123CD' } })

      expect(response.status).toBe(200)
      const body = await response.json<{ failed: { id: string; problem: Problem }[] }>()
      expect(body.failed.map(f => f.problem.errors?.[0]?.field)).toEqual(['plate'])
      expect(await plateOf(id)).toBe('EF456GH')
    })
  })

  describe('trashed entries', () => {
    it('a trashed entry releases its value, and restoring it while taken receives 409', async () => {
      const id = await createVehicle({ name: 'first', plate: 'AB123CD' })
      await admin.delete(`/api/content/vehicles/${id}`)
      await createVehicle({ name: 'second', plate: 'AB123CD' })

      const response = await admin.post(`/api/content/vehicles/${id}/restore`, {})

      expect(response.status).toBe(409)
      const row = await harness.db.prepare('SELECT deleted_at FROM content_vehicles WHERE id = ?').bind(id).first<{ deleted_at: number | null }>()
      expect(row?.deleted_at).not.toBeNull()
    })
  })
})
