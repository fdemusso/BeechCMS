// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — encrypted fields, integration tier. What is stored for a confidential field, and
 * what its blind index matches, against real D1 with the real PrivacyService.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, PrivacyService } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const MASTER_KEY = 'integration-encrypted-fields-master-key'

const vault = defineSeed({
  slug: 'sealed_contacts', label: 'Contact', displayNameAlias: 'title', allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential', filter: true, unique: true } },
    { id: 'br_03', alias: 'salary', label: 'Salary', type: 'number', policies: { classification: 'confidential', filter: true } },
    { id: 'br_04', alias: 'born', label: 'Born', type: 'date', format: 'date', policies: { classification: 'confidential', filter: true } },
    { id: 'br_05', alias: 'seen_at', label: 'Seen at', type: 'date', policies: { classification: 'confidential', filter: true } },
    { id: 'br_06', alias: 'active', label: 'Active', type: 'boolean', policies: { classification: 'confidential', filter: true } },
  ],
})

// A kanban board needs a content type without drafts.
const payroll = defineSeed({
  slug: 'sealed_payroll', label: 'Payroll', displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'salary', label: 'Salary', type: 'number', policies: { classification: 'confidential', filter: true } },
    { id: 'br_03', alias: 'stage', label: 'Stage', type: 'tags', multiple: false, options: [{ value: 'open', color: '#3b82f6' }] },
  ],
})

describe('content slice — encrypted fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [vault, payroll],
      // The bucket holds the deletion ledger a purge writes to.
      env: { PRIVACY_MASTER_KEY: MASTER_KEY, MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  async function createContact(body: Record<string, unknown>): Promise<string> {
    const created = await admin.post('/api/content/sealed_contacts', body)
    expect(created.status).toBe(201) // precondition
    return (await created.json<{ id: string }>()).id
  }

  async function readEmail(path: string): Promise<string | null> {
    const response = await admin.get(path)
    expect(response.status).toBe(200)
    return (await response.json<{ data: { email: string | null } }>()).data.email
  }

  async function idsMatching(columnId: string, type: string, op: string, value: unknown): Promise<string[]> {
    const filters = encodeURIComponent(JSON.stringify([{ columnId, type, conditions: [{ op, value }] }]))
    const response = await admin.get(`/api/content/sealed_contacts?filters=${filters}`)
    expect(response.status).toBe(200)
    return (await response.json<{ items: Array<{ id: string }> }>()).items.map((item) => item.id).sort()
  }

  async function storedRow(id: string, table = 'content_sealed_contacts', key = 'id') {
    return harness.db
      .prepare(`SELECT email, email_bidx FROM ${table} WHERE ${key} = ?`)
      .bind(id)
      .first<{ email: string | null; email_bidx: string | null }>()
  }

  describe('stored values', () => {
    // The ciphertext holds text; the field must still read back as its own type, or a date reads as
    // empty and a `false` cannot be told from a missing value.
    it('a number and a date read back with the type they were written', async () => {
      const id = await createContact({ title: 'Ada', salary: 4200, born: '1990-12-10', seen_at: '2026-05-14T09:00:00.000Z' })

      const response = await admin.get(`/api/content/sealed_contacts/${id}`)

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        data: { salary: 4200, born: '1990-12-10', seen_at: '2026-05-14T09:00:00.000Z' },
      })
    })
  })

  describe('caller input', () => {
    // A value that already has the stored format is still input: it must be encrypted like any
    // other, or it would be read back as something else than what was sent.
    let formatted: string

    beforeEach(async () => {
      formatted = await new PrivacyService(MASTER_KEY).encrypt('inner')
    })

    it('a created value is encrypted, indexed and read back exactly as sent', async () => {
      const response = await admin.post('/api/content/sealed_contacts', { title: 'Ada', email: formatted })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      expect(await readEmail(`/api/content/sealed_contacts/${id}`)).toBe(formatted)
      expect((await storedRow(id))?.email).not.toBe(formatted)
      expect(await idsMatching('email', 'text', 'eq', formatted)).toEqual([id])
    })

    it('an updated value is encrypted, indexed and read back exactly as sent', async () => {
      const id = await createContact({ title: 'Ada', email: 'ada@example.com' })

      const response = await admin.put(`/api/content/sealed_contacts/${id}`, { email: formatted })

      expect(response.status).toBe(200)
      expect(await readEmail(`/api/content/sealed_contacts/${id}`)).toBe(formatted)
      expect((await storedRow(id))?.email).not.toBe(formatted)
      expect(await idsMatching('email', 'text', 'eq', formatted)).toEqual([id])
    })

    it('a drafted value is encrypted and read back exactly as sent', async () => {
      const id = await createContact({ title: 'Ada', email: 'ada@example.com' })

      const response = await admin.put(`/api/content/sealed_contacts/${id}/draft`, { email: formatted })

      expect(response.status).toBe(200)
      expect(await readEmail(`/api/content/sealed_contacts/${id}/draft`)).toBe(formatted)
      expect((await storedRow(id, 'content_sealed_contacts_drafts', 'entry_id'))?.email).not.toBe(formatted)
    })
  })

  describe('the blind index', () => {
    let id: string

    beforeEach(async () => {
      id = await createContact({ title: 'Ada', email: 'old@example.com' })
    })

    it('follows a published draft: filters match the new value and no longer the old one', async () => {
      expect((await admin.put(`/api/content/sealed_contacts/${id}/draft`, { email: 'new@example.com' })).status).toBe(200) // precondition

      const response = await admin.post(`/api/content/sealed_contacts/${id}/draft/publish`)

      expect(response.status).toBe(200)
      expect(await idsMatching('email', 'text', 'eq', 'new@example.com')).toEqual([id])
      expect(await idsMatching('email', 'text', 'eq', 'old@example.com')).toEqual([])
    })

    it('is removed when a publish clears the value', async () => {
      expect((await admin.put(`/api/content/sealed_contacts/${id}/draft`, { email: null })).status).toBe(200) // precondition

      const response = await admin.post(`/api/content/sealed_contacts/${id}/draft/publish`)

      expect(response.status).toBe(200)
      expect(await storedRow(id)).toEqual({ email: null, email_bidx: null })
    })

    it('is removed when an update clears the value, which another entry can then take', async () => {
      const response = await admin.put(`/api/content/sealed_contacts/${id}`, { email: null })

      expect(response.status).toBe(200)
      expect(await storedRow(id)).toEqual({ email: null, email_bidx: null })
      await createContact({ title: 'Grace', email: 'old@example.com' })
    })
  })

  describe('filters on a non-text field', () => {
    let first: string
    let second: string

    beforeEach(async () => {
      first = await createContact({
        title: 'Ada', salary: 100, born: '1990-05-20', seen_at: '2026-01-02T10:30:00.000Z',
      })
      second = await createContact({
        title: 'Grace', salary: 200, born: '1985-12-09', seen_at: '2026-03-04T08:00:00.000Z',
      })
    })

    // Each value is one the field accepts on write: the filter has to hash what the write path hashed.
    const matches: Array<[string, string, unknown]> = [
      ['salary', 'number', 100],
      ['salary', 'number', '100'],
      ['born', 'date', '1990-05-20'],
      ['seen_at', 'date', '2026-01-02T10:30:00.000Z'],
    ]

    it.each(matches)('%s (%s) eq %j matches only the entry holding that value', async (column, type, value) => {
      const result = await idsMatching(column, type, 'eq', value)

      expect(result).toEqual([first])
    })

    // An encrypted boolean column cannot be written yet (its CHECK allows only 0 and 1), so the index
    // the write path would compute, the hash of the stored 1, is set directly.
    it('active (boolean) eq true matches the entry indexed for the stored 1', async () => {
      const bidx = await new PrivacyService(MASTER_KEY).hash('1')
      await harness.db.prepare('UPDATE content_sealed_contacts SET active_bidx = ? WHERE id = ?').bind(bidx, first).run()

      const result = await idsMatching('active', 'boolean', 'eq', true)

      expect(result).toEqual([first])
    })

    it('a value no entry holds matches nothing', async () => {
      const result = await idsMatching('salary', 'number', 'eq', 999999)

      expect(result).toEqual([])
    })
  })

  // These operators take the engine's own filter format, which the list route reads for a kanban column.
  describe('set and negated filters on an encrypted number', () => {
    let first: string
    let second: string

    beforeEach(async () => {
      const created = await admin.post('/api/content/sealed_payroll', { title: 'Ada', salary: 100 })
      const other = await admin.post('/api/content/sealed_payroll', { title: 'Grace', salary: 200 })
      first = (await created.json<{ id: string }>()).id
      second = (await other.json<{ id: string }>()).id
    })

    const operators: Array<[string, unknown, 'first' | 'second']> = [
      ['neq', 100, 'second'],
      ['in', [100], 'first'],
      ['not_in', [100], 'second'],
    ]

    it.each(operators)('%s %j matches only the %s entry', async (op, value, expected) => {
      const filters = encodeURIComponent(JSON.stringify([{ column: 'salary', type: 'number', conditions: [{ op, value }] }]))

      const response = await admin.get(`/api/content/sealed_payroll?kanbanAxis=br_03&filters=${filters}`)

      expect(response.status).toBe(200)
      const { items } = await response.json<{ items: Array<{ id: string }> }>()
      expect(items.map((item) => item.id)).toEqual([expected === 'first' ? first : second])
    })
  })

  describe('an entry whose column cannot be decrypted', () => {
    async function createUnreadable(): Promise<string> {
      const id = await createContact({ title: 'Lost key', email: 'ada@example.com' })
      const foreign = await new PrivacyService('a-key-this-install-does-not-hold').encrypt('ada@example.com')
      await harness.db.prepare('UPDATE content_sealed_contacts SET email = ? WHERE id = ?').bind(foreign, id).run()
      return id
    }

    it('can still be moved to the Trash', async () => {
      const id = await createUnreadable()

      const response = await admin.delete(`/api/content/sealed_contacts/${id}`)

      expect(response.status).toBe(200)
      const row = await harness.db.prepare('SELECT deleted_at FROM content_sealed_contacts WHERE id = ?').bind(id).first<{ deleted_at: number | null }>()
      expect(row?.deleted_at).not.toBeNull()
    })

    it('can still be purged from the Trash', async () => {
      const id = await createUnreadable()
      await harness.db.prepare('UPDATE content_sealed_contacts SET deleted_at = 1 WHERE id = ?').bind(id).run()

      const response = await admin.delete(`/api/content/sealed_contacts/${id}?purge=true`)

      expect(response.status).toBe(200)
      expect(await storedRow(id)).toBeNull()
    })
  })
})
