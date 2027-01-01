// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Seeds slice — integration tier (real D1): the values a table accepts follow the definition, whichever way the
 * seed got there. D1 cannot add or remove a column constraint, so triggers hold the rules (`generateWriteRules`).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, installLegacyColumn, type TestClient, type TestHarness } from '@beechcms/testing'
import type { Branch, Seed } from '@beechcms/core'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

type NewBranch = Omit<Branch, 'id'>

describe('seeds slice — column constraints (real D1)', () => {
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

  const title: NewBranch = { alias: 'title', label: 'Title', type: 'text' }
  const code: NewBranch = { alias: 'code', label: 'Code', type: 'text', requiredOnCreate: true }
  const active: NewBranch = { alias: 'active', label: 'Active', type: 'boolean' }

  // D1 is shared by the whole file: every test names its own seeds.
  let counter = 0
  const uniqueSlug = () => `rules_${++counter}`

  async function createSeed(slug: string, branches: NewBranch[]) {
    const response = await admin.post('/api/seeds', { slug, label: slug, branches, allowDrafts: true })
    expect(response.status, await response.clone().text()).toBe(201)
  }

  async function definitionOf(slug: string): Promise<Seed> {
    return (await (await admin.get(`/api/seeds/${slug}`)).json<{ definition: Seed }>()).definition
  }

  async function saveBranches(slug: string, change: (branches: Branch[]) => (Branch | NewBranch)[]) {
    const definition = await definitionOf(slug)
    const response = await admin.put(`/api/seeds/${slug}`, { ...definition, branches: change(definition.branches) })
    expect(response.status, await response.clone().text()).toBe(200)
  }

  async function createEntry(slug: string, data: Record<string, unknown>) {
    const response = await admin.post(`/api/content/${slug}`, data)
    expect(response.status, await response.clone().text()).toBe(201)
    return (await response.json<{ id: string }>()).id
  }

  /** A write that skips the API: what the table itself accepts. */
  const insert = (slug: string, column: string, value: unknown) =>
    harness.db.prepare(`INSERT INTO content_${slug} (id, slug, title, ${column}) VALUES (?, ?, 't', ?)`)
      .bind(crypto.randomUUID(), `s-${column}-${String(value)}`, value).run()

  /** The table as versions before the triggers left it. */
  async function removeRules(slug: string) {
    for (const table of [`content_${slug}`, `content_${slug}_drafts`]) {
      for (const event of ['insert', 'update']) await harness.db.prepare(`DROP TRIGGER IF EXISTS rule_${table}_${event}`).run()
    }
  }

  it.each(['created with the seed', 'added later'])('the table refuses a missing required value and a boolean out of range when the fields are %s', async (path) => {
    const slug = uniqueSlug()
    const later = path === 'added later'

    await createSeed(slug, later ? [title] : [title, code, active])
    if (later) await saveBranches(slug, branches => [...branches, code, active])

    await expect(insert(slug, 'active', 1)).rejects.toThrow(`NOT NULL constraint failed: content_${slug}.code`)
    await expect(harness.db.prepare(`INSERT INTO content_${slug} (id, slug, code, active) VALUES ('x', 'x', 'c', 9)`).run())
      .rejects.toThrow(`CHECK constraint failed: content_${slug}.active`)
    await createEntry(slug, { title: 'valid', code: 'c', active: true })
  })

  it('a field that stops being required can be left out, also on a table that an earlier version created', async () => {
    const slug = uniqueSlug()
    await createSeed(slug, [title, code])
    await createEntry(slug, { title: 'first', code: 'kept' })
    await installLegacyColumn(harness.db, `content_${slug}`, 'code', "TEXT NOT NULL DEFAULT ''")

    await saveBranches(slug, branches => branches.map(b => (b.alias === 'code' ? { ...b, requiredOnCreate: false } : b)))
    await createEntry(slug, { title: 'second' })

    const rows = await harness.db.prepare(`SELECT title, code FROM content_${slug} ORDER BY title`).all()
    expect(rows.results).toEqual([{ title: 'first', code: 'kept' }, { title: 'second', code: null }])
  })

  it('an entry that breaks a newer rule keeps its value and can still be edited and deleted', async () => {
    const slug = uniqueSlug()
    await createSeed(slug, [title, active])
    const id = await createEntry(slug, { title: 'old' })
    await removeRules(slug)
    await harness.db.prepare(`UPDATE content_${slug} SET active = 9`).run()

    await saveBranches(slug, branches => [...branches, code])
    const edited = await admin.put(`/api/content/${slug}/${id}`, { title: 'edited' })

    expect(edited.status, await edited.clone().text()).toBe(200)
    expect(await harness.db.prepare(`SELECT title, code, active FROM content_${slug}`).first()).toEqual({ title: 'edited', code: null, active: 9 })
    await expect(harness.db.prepare(`UPDATE content_${slug} SET active = 8`).run()).rejects.toThrow('CHECK constraint failed')
    expect((await admin.delete(`/api/content/${slug}/${id}`)).status).toBeLessThan(300)
  })

  it('the rules survive a rename, a retype and a drop of other fields', async () => {
    const slug = uniqueSlug()
    await createSeed(slug, [title, { ...code, alias: 'ref' }, { ...active, type: 'text' }, { ...active, alias: 'extra' }])
    const ids = new Map((await definitionOf(slug)).branches.map(b => [b.alias, b.id]))

    const renamed = await admin.patch(`/api/seeds/${slug}/branches/${ids.get('ref')}/rename`, { newAlias: 'code', confirm: `${slug}.ref` })
    const retyped = await admin.patch(`/api/seeds/${slug}/branches/${ids.get('active')}/retype`, { newType: 'boolean', confirm: `${slug}.active` })
    const dropped = await admin.delete(`/api/seeds/${slug}/branches/${ids.get('extra')}`, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: `${slug}.extra` }),
    })

    expect([renamed.status, retyped.status, dropped.status]).toEqual([200, 200, 200])
    await expect(insert(slug, 'active', 1)).rejects.toThrow('NOT NULL constraint failed')
    await expect(harness.db.prepare(`INSERT INTO content_${slug} (id, slug, code, active) VALUES ('x', 'x', 'c', 9)`).run())
      .rejects.toThrow('CHECK constraint failed')
  })
})
