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
  ],
})

describe('content slice — encrypted fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [vault],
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
