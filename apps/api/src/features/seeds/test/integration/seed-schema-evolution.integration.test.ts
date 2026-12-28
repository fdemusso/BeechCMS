// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Seeds slice — integration tier (real D1): a schema created, changed and then changed again through the
 * HTTP surface, so every statement the engine plans runs against what the previous one really left behind.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

interface BranchBody {
  id: string
  alias: string
  type: string
  policies?: Record<string, unknown>
}

interface SeedRecordBody {
  definition: { branches: BranchBody[]; allowDrafts?: boolean } & Record<string, unknown>
}

describe('seeds slice — schema evolution (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  const title = { alias: 'title', label: 'Title', type: 'text', policies: { search: false, filter: false } }

  // D1 is shared by the whole file: every test names its own seeds.
  let counter = 0
  const uniqueSlug = (name: string) => `evo_${name}_${++counter}`

  async function createSeed(slug: string, branches: object[], extra: Record<string, unknown> = {}) {
    const response = await admin.post('/api/seeds', { slug, label: slug, branches, ...extra })
    expect(response.status, await response.clone().text()).toBe(201)
  }

  async function definitionOf(slug: string) {
    return (await (await admin.get(`/api/seeds/${slug}`)).json<SeedRecordBody>()).definition
  }

  /** Re-PUT the stored definition with `change` applied to it. */
  async function updateSeed(slug: string, change: (definition: SeedRecordBody['definition']) => object) {
    const response = await admin.put(`/api/seeds/${slug}`, change(await definitionOf(slug)))
    expect(response.status, await response.clone().text()).toBe(200)
  }

  async function createEntry(slug: string, data: Record<string, unknown>) {
    const response = await admin.post(`/api/content/${slug}`, data)
    expect(response.status, await response.clone().text()).toBe(201)
  }

  async function columns(table: string) {
    const rows = await harness.db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    return rows.results.map(row => row.name)
  }

  async function matches(slug: string, term: string) {
    const rows = await harness.db.prepare(`SELECT entry_id FROM fts_${slug} WHERE fts_${slug} MATCH ?`).bind(term).all()
    return rows.results.length
  }

  describe('what reaches the DDL', () => {
    const relation = { alias: 'parent', label: 'Parent', type: 'relation' }

    it.each([
      ['a single-value relation with an unknown onDelete', { ...relation, onDelete: 'SET DEFAULT' }],
      ['a multi-relation with an unknown onDelete', { ...relation, multiple: true, onDelete: 'SET DEFAULT' }],
      ['an unknown field type', { alias: 'extra', label: 'Extra', type: 'varchar' }],
    ])('rejects %s with 422 and creates nothing', async (_name, branch) => {
      const target = uniqueSlug('target')
      const source = uniqueSlug('source')
      await createSeed(target, [title])
      const branches = [title, branch.type === 'relation' ? { ...branch, targetSeed: target } : branch]

      const response = await admin.post('/api/seeds', { slug: source, label: source, branches })

      expect(response.status, await response.clone().text()).toBe(422)
      expect((await response.json<{ type: string }>()).type).toMatch(/validation-failed$/)
      expect(await columns(`content_${source}`)).toEqual([])
    })
  })

  describe('full-text index after a policy change', () => {
    const notes = { alias: 'notes', label: 'Notes', type: 'text', policies: { search: true } }
    const summary = { alias: 'summary', label: 'Summary', type: 'text', policies: { search: true } }

    it.each([
      ['is made private', { public: false }],
      ['is classified internal', { classification: 'internal' }],
      ['has search turned off', { search: false }],
    ])('drops a field from the index once it %s', async (_name, policies) => {
      const slug = uniqueSlug('fts')
      await createSeed(slug, [title, notes, summary])
      await createEntry(slug, { title: 'first', notes: 'heron', summary: 'willow' })

      await updateSeed(slug, definition => ({
        ...definition,
        branches: definition.branches.map(b => (b.alias === 'notes' ? { ...b, policies } : b)),
      }))
      await createEntry(slug, { title: 'second', notes: 'otter', summary: 'cedar' })

      expect(await columns(`fts_${slug}`)).toEqual(['entry_id', 'summary'])
      expect(await matches(slug, 'heron')).toBe(0)
      expect(await matches(slug, 'otter')).toBe(0)
      expect(await matches(slug, 'willow OR cedar')).toBe(2)
    })

    it('removes the index when no field is searchable any more', async () => {
      const slug = uniqueSlug('fts_none')
      await createSeed(slug, [title, notes])
      await createEntry(slug, { title: 'first', notes: 'heron' })

      await updateSeed(slug, definition => ({
        ...definition,
        branches: definition.branches.map(b => (b.alias === 'notes' ? { ...b, policies: { public: false } } : b)),
      }))

      expect(await columns(`fts_${slug}`)).toEqual([])
      await createEntry(slug, { title: 'second', notes: 'otter' })
    })

    it('indexes the existing rows once a field becomes searchable', async () => {
      const slug = uniqueSlug('fts_on')
      await createSeed(slug, [title, { ...notes, policies: { search: false } }])
      await createEntry(slug, { title: 'first', notes: 'heron' })

      await updateSeed(slug, definition => ({
        ...definition,
        branches: definition.branches.map(b => (b.alias === 'notes' ? { ...b, policies: { search: true } } : b)),
      }))

      expect(await matches(slug, 'heron')).toBe(1)
    })
  })
})
