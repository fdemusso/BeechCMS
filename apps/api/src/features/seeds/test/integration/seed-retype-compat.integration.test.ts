// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Seeds slice — retype data-compatibility integration tier. A value either keeps what it says in the
 * form the new type stores, or the endpoint refuses the retype with 422, names the entries, and leaves both the
 * stored data and the seed definition untouched.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

interface SeedRecordBody {
  definition: { branches: Array<{ id: string; alias: string; type: string }> }
}

describe('seeds slice — retype compatibility (real D1)', () => {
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

  async function createSeedWithNotes(slug: string, notes: Array<string | null>) {
    await admin.post('/api/seeds', {
      slug,
      label: slug,
      branches: [
        { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
        { alias: 'note', label: 'Note', type: 'text', policies: { filter: false, search: false } },
      ],
    })
    for (const [i, note] of notes.entries()) {
      await harness.db
        .prepare(`INSERT INTO content_${slug} (id, slug, status, title, note, created_at, updated_at) VALUES (?, ?, 'published', 't', ?, 1, 1)`)
        .bind(`id_${i}`, `row-${i}`, note)
        .run()
    }
    const record = await (await admin.get(`/api/seeds/${slug}`)).json<SeedRecordBody>()
    const branch = record.definition.branches.find(b => b.alias === 'note')
    if (!branch) throw new Error('note branch not found')
    return branch.id
  }

  async function readNotes(slug: string) {
    const rs = await harness.db.prepare(`SELECT note FROM content_${slug} ORDER BY id`).all<{ note: unknown }>()
    return (rs.results ?? []).map(r => r.note)
  }

  it.each([
    ['non_numeric', 'non-numeric text', 'N/A'],
    ['prefix', 'numeric prefix with trailing garbage', '42 apples'],
    ['empty', 'empty string', ''],
  ])('refuses text -> number with 422 and keeps data intact for %s', async (key, _label, value) => {
    const slug = `retype_num_${key}`
    const branchId = await createSeedWithNotes(slug, ['7', value])

    const response = await admin.patch(`/api/seeds/${slug}/branches/${branchId}/retype`, {
      newType: 'number',
      confirm: `${slug}.note`,
    })

    expect(response.status).toBe(422)
    const body = await response.json<{ type: string; detail: string }>()
    expect(body.type).toContain('retype-data-incompatible')
    expect(body.detail).toContain('1')
    expect(await readNotes(slug)).toEqual(['7', value])
    const record = await (await admin.get(`/api/seeds/${slug}`)).json<SeedRecordBody>()
    expect(record.definition.branches.find(b => b.alias === 'note')?.type).toBe('text')
  })

  it('allows text -> number when every value is a clean number or NULL', async () => {
    const branchId = await createSeedWithNotes('retype_ok', ['7', '3.5', null])

    const response = await admin.patch(`/api/seeds/retype_ok/branches/${branchId}/retype`, {
      newType: 'number',
      confirm: 'retype_ok.note',
    })

    expect(response.status).toBe(200)
    expect(await readNotes('retype_ok')).toEqual([7, 3.5, null])
  })

  it('allows text -> richtext regardless of content (lossless)', async () => {
    const branchId = await createSeedWithNotes('retype_text', ['N/A', '42 apples'])

    const response = await admin.patch(`/api/seeds/retype_text/branches/${branchId}/retype`, {
      newType: 'richtext',
      confirm: 'retype_text.note',
    })

    expect(response.status).toBe(200)
    expect(await readNotes('retype_text')).toEqual(['N/A', '42 apples'])
  })

  async function createSeedWithField(slug: string, type: string, values: unknown[]) {
    await admin.post('/api/seeds', {
      slug,
      label: slug,
      allowDrafts: true,
      branches: [{ alias: 'title', label: 'Title', type: 'text' }, { alias: 'note', label: 'Note', type }],
    })
    const ids: string[] = []
    for (const [index, note] of values.entries()) {
      const response = await admin.post(`/api/content/${slug}`, { title: `Entry ${index}`, note })
      expect(response.status, await response.clone().text()).toBe(201)
      ids.push((await response.json<{ id: string }>()).id)
    }
    const record = await (await admin.get(`/api/seeds/${slug}`)).json<SeedRecordBody>()
    return { ids, branchId: record.definition.branches.find(b => b.alias === 'note')!.id }
  }

  const readNote = async (slug: string, id: string) =>
    (await (await admin.get(`/api/content/${slug}/${id}`)).json<{ data: { note: unknown } }>()).data.note

  it.each([
    ['number', 'text', 5, '5'],
    ['number', 'text', 0.30000000000000004, '0.30000000000000004'],
    ['boolean', 'text', true, 'true'],
    ['date', 'text', '2024-02-29T10:00:00.000Z', '2024-02-29T10:00:00.000Z'],
    ['text', 'date', '2024-02-29', '2024-02-29T00:00:00.000Z'],
    ['text', 'date', '2024-01-01T10:00:30.000-01:30', '2024-01-01T11:30:30.000Z'],
    ['text', 'tags', 'news', ['news']],
    ['text', 'richtext', '5', '5'],
    ['tags', 'text', ['a', 'b'], '["a","b"]'],
    ['json', 'text', { a: 1 }, '{"a":1}'],
    ['number', 'boolean', 1, true],
  ])('%s -> %s keeps %j, read back through the API', async (from, to, value, expected) => {
    const slug = `retype_keep_${from}_${to}_${JSON.stringify(value).replace(/\W/g, '').toLowerCase()}`
    const { ids, branchId } = await createSeedWithField(slug, from, [value])

    const response = await admin.patch(`/api/seeds/${slug}/branches/${branchId}/retype`, { newType: to, confirm: `${slug}.note` })

    expect(response.status, await response.clone().text()).toBe(200)
    expect(await readNote(slug, ids[0]!)).toEqual(expected)
  })

  it.each([
    ['number', 'boolean', 1, 5],
    ['text', 'number', '1', '1e400'],
    ['text', 'number', '1', '12345678901234567890'],
    ['text', 'date', '2024-01-01', '99999999999999999999'],
    ['number', 'date', 1, 1700000000000],
    ['text', 'json', '{"a":1}', 'hello'],
    ['text', 'file', 'https://cdn.test/a.png', 'hello'],
  ])('%s -> %s accepts %j but refuses %j, names its entry and changes nothing', async (from, to, valid, invalid) => {
    const slug = `retype_no_${from}_${to}_${String(invalid).slice(0, 5).toLowerCase()}`
    const { ids, branchId } = await createSeedWithField(slug, from, [valid, invalid])

    const response = await admin.patch(`/api/seeds/${slug}/branches/${branchId}/retype`, { newType: to, confirm: `${slug}.note` })

    expect(response.status).toBe(422)
    const body = await response.json<{ type: string; detail: string; errors: { field: string; received: string }[] }>()
    expect(body.type).toMatch(/retype-data-incompatible$/)
    expect(body.errors).toMatchObject([{ field: 'note', received: 'incompatible' }])
    expect(body.detail).toContain(ids[1])
    expect(body.detail).not.toContain(ids[0])
    expect([await readNote(slug, ids[0]!), await readNote(slug, ids[1]!)]).toEqual([valid, invalid])
  })

  it('refuses a value that only a pending draft holds', async () => {
    const { ids, branchId } = await createSeedWithField('retype_draft', 'number', [1])
    const saved = await admin.put(`/api/content/retype_draft/${ids[0]}/draft`, { note: 7 })
    expect(saved.status).toBe(200)

    const response = await admin.patch(`/api/seeds/retype_draft/branches/${branchId}/retype`, { newType: 'boolean', confirm: 'retype_draft.note' })

    expect(response.status).toBe(422)
    expect((await response.json<{ detail: string }>()).detail).toContain(ids[0])
    const draft = await harness.db.prepare('SELECT note FROM content_retype_draft_drafts').first<{ note: number }>()
    expect(draft?.note).toBe(7)
  })
})
