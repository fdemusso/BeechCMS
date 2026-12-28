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
      env: { PRIVACY_MASTER_KEY: 'test-master-key-32-chars-minimum-1234567890' },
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

  async function branchId(slug: string, alias: string) {
    return (await definitionOf(slug)).branches.find(b => b.alias === alias)!.id
  }

  async function renameBranch(slug: string, from: string, to: string) {
    const response = await admin.patch(`/api/seeds/${slug}/branches/${await branchId(slug, from)}/rename`, { newAlias: to, confirm: `${slug}.${from}` })
    expect(response.status, await response.clone().text()).toBe(200)
  }

  async function dropBranch(slug: string, alias: string) {
    return admin.delete(`/api/seeds/${slug}/branches/${await branchId(slug, alias)}`, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: `${slug}.${alias}` }),
    })
  }

  async function dropOrphan(slug: string, column: string) {
    return admin.delete(`/api/seeds/${slug}/orphans/${column}`, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: `${slug}.${column}` }),
    })
  }

  async function indexes(table: string) {
    const rows = await harness.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name`)
      .bind(table)
      .all<{ name: string }>()
    return rows.results.map(row => row.name)
  }

  async function triggers(table: string) {
    const rows = await harness.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? ORDER BY name`)
      .bind(table)
      .all<{ name: string }>()
    return rows.results.map(row => row.name)
  }

  async function values(table: string, column: string) {
    const rows = await harness.db.prepare(`SELECT ${column} AS value FROM ${table} ORDER BY ${column}`).all<{ value: unknown }>()
    return rows.results.map(row => row.value)
  }

  const encrypted = (alias: string, policies: Record<string, unknown> = {}) => ({
    alias, label: alias, type: 'text', policies: { classification: 'confidential', ...policies },
  })

  describe('renamed fields', () => {
    it('keeps the blind index with an encrypted field, so writes, updates and uniqueness still work', async () => {
      const slug = uniqueSlug('ren_enc')
      await createSeed(slug, [title, encrypted('email', { unique: true })], { allowDrafts: true })
      await createEntry(slug, { title: 'first', email: 'a@example.com' })
      const hashes = await values(`content_${slug}`, 'email_bidx')

      await renameBranch(slug, 'email', 'mail')
      await updateSeed(slug, definition => definition)

      expect(await columns(`content_${slug}`)).not.toContain('email_bidx')
      expect(await columns(`content_${slug}_drafts`)).toContain('mail_bidx')
      expect(await values(`content_${slug}`, 'mail_bidx')).toEqual(hashes)
      await createEntry(slug, { title: 'second', mail: 'b@example.com' })
      const duplicate = await admin.post(`/api/content/${slug}`, { title: 'third', mail: 'a@example.com' })
      expect(duplicate.status).toBe(409)
    })

    it('moves the value index to the new name, and the field can then be retyped and dropped', async () => {
      const slug = uniqueSlug('ren_idx')
      await createSeed(slug, [title, { alias: 'price', label: 'Price', type: 'number' }])

      await renameBranch(slug, 'price', 'cost')
      const renamed = await indexes(`content_${slug}`)
      const retype = await admin.patch(`/api/seeds/${slug}/branches/${await branchId(slug, 'cost')}/retype`, { newType: 'text', confirm: `${slug}.cost` })
      const drop = await dropBranch(slug, 'cost')

      expect(renamed).toContain(`idx_${slug}_cost`)
      expect(renamed).not.toContain(`idx_${slug}_price`)
      expect(retype.status, await retype.clone().text()).toBe(200)
      expect(drop.status, await drop.clone().text()).toBe(200)
      expect(await columns(`content_${slug}`)).not.toContain('cost')
    })

    it('leaves an index added by hand in place', async () => {
      const slug = uniqueSlug('ren_custom')
      await createSeed(slug, [title, { alias: 'price', label: 'Price', type: 'number' }])
      await harness.db.prepare(`CREATE INDEX custom_${slug} ON content_${slug}(status, price)`).run()

      await renameBranch(slug, 'price', 'cost')

      expect(await indexes(`content_${slug}`)).toContain(`custom_${slug}`)
    })

    it('frees the index and trigger names of a renamed multi-relation for the next field that takes the alias', async () => {
      const target = uniqueSlug('ren_target')
      const slug = uniqueSlug('ren_rel')
      const relation = (alias: string) => ({ alias, label: alias, type: 'relation', targetSeed: target, multiple: true })
      await createSeed(target, [title])
      await createSeed(slug, [title, relation('tags')], { allowDrafts: true })

      await renameBranch(slug, 'tags', 'topics')
      await updateSeed(slug, definition => ({ ...definition, branches: [...definition.branches, relation('tags')] }))

      for (const alias of ['tags', 'topics']) {
        const table = `rel_${slug}_${alias}`
        expect(await indexes(table)).toEqual([`idx_${table}_parent`, `idx_${table}_target`])
        expect(await triggers(table)).toEqual([`rev_${table}_delete`, `rev_${table}_insert`, `rev_${table}_update`])
      }
    })
  })

  describe('dropping a field whose policies changed', () => {
    it.each([
      ['filtering was turned off', { filter: false }],
      ['search and filtering were turned off', { filter: false, search: false }],
      ['the field became unique, then stopped being filterable', { filter: false, unique: true }],
    ])('drops the field once %s', async (_name, policies) => {
      const slug = uniqueSlug('drop_policy')
      await createSeed(slug, [title, { alias: 'notes', label: 'Notes', type: 'text' }])
      await updateSeed(slug, definition => ({
        ...definition,
        branches: definition.branches.map(b => (b.alias === 'notes' ? { ...b, policies } : b)),
      }))

      const response = await dropBranch(slug, 'notes')

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await columns(`content_${slug}`)).not.toContain('notes')
    })

    it('drops the blind index column together with an encrypted field', async () => {
      const slug = uniqueSlug('drop_enc')
      await createSeed(slug, [title, encrypted('secret')], { allowDrafts: true })

      const response = await dropBranch(slug, 'secret')

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await columns(`content_${slug}`)).not.toContain('secret_bidx')
      expect(await columns(`content_${slug}_drafts`)).not.toContain('secret_bidx')
    })

    it('drops an orphan column that an earlier update left behind with its indexes', async () => {
      const slug = uniqueSlug('drop_orphan')
      await createSeed(slug, [title, { alias: 'notes', label: 'Notes', type: 'text' }])
      // The index an earlier version left under the old alias of a renamed field.
      await harness.db.prepare(`CREATE INDEX idx_${slug}_memo ON content_${slug}(notes)`).run()
      await updateSeed(slug, definition => ({ ...definition, branches: definition.branches.filter(b => b.alias !== 'notes') }))

      const response = await dropOrphan(slug, 'notes')

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await columns(`content_${slug}`)).not.toContain('notes')
    })
  })

  describe('a database damaged by an earlier rename', () => {
    /** What a rename used to leave behind: the column and the definition carry the new alias, nothing else does. */
    async function renameColumnOnly(slug: string, from: string, to: string) {
      const definition = await definitionOf(slug)
      const renamed = { ...definition, branches: definition.branches.map(b => (b.alias === from ? { ...b, alias: to } : b)) }
      await harness.db.prepare(`ALTER TABLE content_${slug} RENAME COLUMN ${from} TO ${to}`).run()
      if (definition.allowDrafts) await harness.db.prepare(`ALTER TABLE content_${slug}_drafts RENAME COLUMN ${from} TO ${to}`).run()
      await harness.db.prepare('UPDATE seeds SET definition = ? WHERE slug = ?').bind(JSON.stringify(renamed), slug).run()
      __resetSeedRegistryCache()
    }

    it('gives each encrypted field its hashes back on the next update', async () => {
      const slug = uniqueSlug('damaged_enc')
      await createSeed(slug, [title, encrypted('email'), encrypted('phone', { unique: true })], { allowDrafts: true })
      await createEntry(slug, { title: 'first', email: 'a@example.com', phone: '123' })
      const emails = await values(`content_${slug}`, 'email_bidx')
      const phones = await values(`content_${slug}`, 'phone_bidx')
      await renameColumnOnly(slug, 'email', 'mail')
      await renameColumnOnly(slug, 'phone', 'mobile')

      await updateSeed(slug, definition => definition)

      expect(await values(`content_${slug}`, 'mail_bidx')).toEqual(emails)
      expect(await values(`content_${slug}`, 'mobile_bidx')).toEqual(phones)
      expect(await columns(`content_${slug}`)).not.toContain('email_bidx')
      expect(await columns(`content_${slug}_drafts`)).toEqual(expect.arrayContaining(['mail_bidx', 'mobile_bidx']))
      await createEntry(slug, { title: 'second', mail: 'b@example.com', mobile: '456' })
    })

    it('gives a new field the index a renamed one still holds under its alias', async () => {
      const slug = uniqueSlug('damaged_idx')
      await createSeed(slug, [title, { alias: 'price', label: 'Price', type: 'number' }])
      await renameColumnOnly(slug, 'price', 'cost')

      await updateSeed(slug, definition => ({
        ...definition,
        branches: [...definition.branches, { id: 'br_90', alias: 'price', label: 'Price', type: 'number' }],
      }))

      const rows = await harness.db.prepare(`PRAGMA index_info(idx_${slug}_price)`).all<{ name: string }>()
      expect(rows.results.map(row => row.name)).toEqual(['price'])
      expect(await indexes(`content_${slug}`)).toContain(`idx_${slug}_cost`)
    })
  })

  describe('draft tables', () => {
    const notes = { alias: 'notes', label: 'Notes', type: 'text' }

    async function createId(slug: string, data: Record<string, unknown>) {
      const response = await admin.post(`/api/content/${slug}`, data)
      expect(response.status, await response.clone().text()).toBe(201)
      return (await response.json<{ id: string }>()).id
    }

    it('receives a field added to a seed that already has drafts', async () => {
      const slug = uniqueSlug('draft_add')
      await createSeed(slug, [title], { allowDrafts: true })
      const id = await createId(slug, { title: 'first' })
      await updateSeed(slug, definition => ({
        ...definition,
        branches: [...definition.branches, notes, encrypted('secret', { filter: false })],
      }))

      const response = await admin.put(`/api/content/${slug}/${id}/draft`, { title: 'first', notes: 'pending', secret: 'hidden' })

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await values(`content_${slug}_drafts`, 'notes')).toEqual(['pending'])
    })

    it('is created when drafts are turned on for an existing seed', async () => {
      const target = uniqueSlug('draft_target')
      const slug = uniqueSlug('draft_on')
      await createSeed(target, [title])
      await createSeed(slug, [title, notes, { alias: 'tags', label: 'Tags', type: 'relation', targetSeed: target, multiple: true }])
      const id = await createId(slug, { title: 'first' })
      await updateSeed(slug, definition => ({ ...definition, allowDrafts: true }))

      const response = await admin.put(`/api/content/${slug}/${id}/draft`, { title: 'first', notes: 'pending' })

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await values(`content_${slug}_drafts`, 'notes')).toEqual(['pending'])
    })

    it('catches up on the next update when it missed a field, keeping the pending drafts', async () => {
      const slug = uniqueSlug('draft_behind')
      await createSeed(slug, [title, notes], { allowDrafts: true })
      const id = await createId(slug, { title: 'first' })
      const saved = await admin.put(`/api/content/${slug}/${id}/draft`, { title: 'pending title' })
      expect(saved.status).toBe(200)
      // What an earlier version left: the field reached the content table only.
      await harness.db.prepare(`ALTER TABLE content_${slug}_drafts DROP COLUMN notes`).run()

      await updateSeed(slug, definition => definition)

      expect(await columns(`content_${slug}_drafts`)).toContain('notes')
      expect(await values(`content_${slug}_drafts`, 'title')).toEqual(['pending title'])
    })

    it('does not stop a field it never got from being renamed, retyped and dropped', async () => {
      const slug = uniqueSlug('draft_missing')
      await createSeed(slug, [title, { alias: 'price', label: 'Price', type: 'number' }], { allowDrafts: true })
      await harness.db.prepare(`DROP INDEX IF EXISTS idx_${slug}_price`).run()
      await harness.db.prepare(`ALTER TABLE content_${slug}_drafts DROP COLUMN price`).run()

      await renameBranch(slug, 'price', 'cost')
      const retype = await admin.patch(`/api/seeds/${slug}/branches/${await branchId(slug, 'cost')}/retype`, { newType: 'text', confirm: `${slug}.cost` })
      const drop = await dropBranch(slug, 'cost')

      expect(retype.status, await retype.clone().text()).toBe(200)
      expect(drop.status, await drop.clone().text()).toBe(200)
      expect(await columns(`content_${slug}`)).not.toContain('cost')
    })
  })

  describe('a field that starts needing a blind index', () => {
    const code = { alias: 'code', label: 'Code', type: 'text', policies: { unique: true } }

    it('is added to an existing seed as an encrypted field, then enforces uniqueness', async () => {
      const slug = uniqueSlug('enc_add')
      await createSeed(slug, [title], { allowDrafts: true })
      await createEntry(slug, { title: 'first' })

      await updateSeed(slug, definition => ({
        ...definition,
        branches: [...definition.branches, encrypted('secret', { unique: true })],
      }))

      expect(await columns(`content_${slug}`)).toContain('secret_bidx')
      expect(await columns(`content_${slug}_drafts`)).toContain('secret_bidx')
      await createEntry(slug, { title: 'second', secret: 'one' })
      const duplicate = await admin.post(`/api/content/${slug}`, { title: 'third', secret: 'one' })
      expect(duplicate.status).toBe(409)
    })

    it.each([
      ['a unique field becomes encrypted', code, { unique: true, classification: 'confidential' }],
      ['filtering is turned on for an encrypted field', encrypted('code', { filter: false }), { classification: 'confidential', unique: true }],
    ])('gets the column and moves the unique index to it when %s', async (_name, branch, policies) => {
      const slug = uniqueSlug('enc_change')
      await createSeed(slug, [title, branch])

      await updateSeed(slug, definition => ({
        ...definition,
        branches: definition.branches.map(b => (b.alias === 'code' ? { ...b, policies } : b)),
      }))

      const index = await harness.db.prepare(`PRAGMA index_info("uq_${slug}:code")`).all<{ name: string }>()
      expect(index.results.map(row => row.name)).toEqual(['code_bidx'])
      await createEntry(slug, { title: 'first', code: 'one' })
      const duplicate = await admin.post(`/api/content/${slug}`, { title: 'second', code: 'one' })
      expect(duplicate.status).toBe(409)
    })

    it('starts with an empty blind index when a column of that name was left behind', async () => {
      const slug = uniqueSlug('enc_left')
      await createSeed(slug, [title])
      await createEntry(slug, { title: 'first' })
      // What dropping an encrypted field used to leave: its blind index column, hashes included.
      await harness.db.prepare(`ALTER TABLE content_${slug} ADD COLUMN secret_bidx TEXT`).run()
      await harness.db.prepare(`UPDATE content_${slug} SET secret_bidx = 'hash-of-a-dropped-value'`).run()

      await updateSeed(slug, definition => ({ ...definition, branches: [...definition.branches, encrypted('secret')] }))

      expect(await values(`content_${slug}`, 'secret_bidx')).toEqual([null])
    })
  })

  describe('full-text search after a field is dropped', () => {
    const headline = { alias: 'headline', label: 'Headline', type: 'text', policies: { search: true } }
    const body = { alias: 'body', label: 'Body', type: 'text', policies: { search: true } }

    it('still finds the other fields, old entries and new ones', async () => {
      const slug = uniqueSlug('fts_drop')
      await createSeed(slug, [title, headline, body])
      await createEntry(slug, { title: 'first', headline: 'willow', body: 'heron' })

      const response = await dropBranch(slug, 'body')

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await columns(`fts_${slug}`)).toEqual(['entry_id', 'headline'])
      await createEntry(slug, { title: 'second', headline: 'cedar' })
      expect(await matches(slug, 'willow OR cedar')).toBe(2)
    })

    it('still finds the other fields when the dropped column is an orphan the index still holds', async () => {
      const slug = uniqueSlug('fts_orphan')
      await createSeed(slug, [title, headline, body])
      await createEntry(slug, { title: 'first', headline: 'willow', body: 'heron' })
      // What an update that removed a field used to leave: the definition without it, the index with it.
      const definition = await definitionOf(slug)
      const pruned = { ...definition, branches: definition.branches.filter(b => b.alias !== 'body') }
      await harness.db.prepare('UPDATE seeds SET definition = ? WHERE slug = ?').bind(JSON.stringify(pruned), slug).run()
      __resetSeedRegistryCache()

      const response = await dropOrphan(slug, 'body')

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await columns(`fts_${slug}`)).toEqual(['entry_id', 'headline'])
      expect(await matches(slug, 'willow')).toBe(1)
    })
  })
})
