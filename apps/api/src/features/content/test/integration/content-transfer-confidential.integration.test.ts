// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — export and import of protected fields, integration tier (real D1, real R2,
 * real PrivacyService): what leaves in a file, what the activity log records, and what a file
 * puts into the raw row.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const MASTER_KEY = 'integration-transfer-privacy-master-key'
const MEDIA_BUCKET = (env as unknown as Record<string, R2Bucket>).MEDIA_BUCKET

const people = defineSeed({
  slug: 'transfer_people', label: 'Person', displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential', filter: true, unique: true } },
    { id: 'br_03', alias: 'salary', label: 'Salary', type: 'number', policies: { classification: 'confidential' } },
    { id: 'br_04', alias: 'born', label: 'Born', type: 'date', format: 'date', policies: { classification: 'confidential' } },
    { id: 'br_05', alias: 'pin', label: 'Pin', type: 'text', policies: { classification: 'restricted' } },
    { id: 'br_06', alias: 'phone', label: 'Phone', type: 'text', policies: { visibility: 'masked' } },
    { id: 'br_07', alias: 'memo', label: 'Memo', type: 'text', policies: { classification: 'confidential', visibility: 'hidden' } },
    { id: 'br_08', alias: 'note', label: 'Note', type: 'text' },
  ],
})

const PLAIN_COLUMNS = ['id', 'slug', 'status', 'created_at', 'updated_at', 'title', 'note']
const CONFIDENTIAL_COLUMNS = ['confidential:email', 'confidential:salary', 'confidential:born']
const INCLUDED_COLUMNS = [...PLAIN_COLUMNS.slice(0, 6), ...CONFIDENTIAL_COLUMNS, 'note']

const ADA = {
  title: 'Ada', slug: 'ada', email: 'ada@example.com', salary: 4200, born: '1990-12-10',
  pin: 'pin-1234', phone: '555-0100', memo: 'private memo', note: 'first',
}

describe('content slice — protected fields in export and import (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [people],
      env: { PRIVACY_MASTER_KEY: MASTER_KEY, MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await env.DB.prepare("DELETE FROM activity_logs WHERE action = 'export'").run()
    admin = await harness.asUser('admin')
  })

  async function createAda(): Promise<void> {
    const created = await admin.post('/api/content/transfer_people', ADA)
    expect(created.status).toBe(201) // precondition
  }

  async function exportFile(query: string): Promise<string> {
    const response = await admin.get(`/api/content/transfer_people/export?${query}`)
    expect(response.status).toBe(200)
    return response.text()
  }

  async function exportLog() {
    const row = await env.DB
      .prepare("SELECT entity_type, entity_id, details FROM activity_logs WHERE action = 'export'")
      .first<{ entity_type: string; entity_id: string; details: string }>()
    return row
  }

  describe('GET /api/content/:slug/export', () => {
    it('leaves confidential, restricted, masked and hidden fields out of the header and the lines by default', async () => {
      await createAda()

      const csv = await exportFile('format=csv')
      const ndjson = await exportFile('format=ndjson')

      expect(csv.split('\r\n')[0].split(',')).toEqual(PLAIN_COLUMNS)
      expect(Object.keys(JSON.parse(ndjson.trim()) as object)).toEqual(PLAIN_COLUMNS)
      expect(csv).not.toContain('ada@example.com')
    })

    it('carries confidential fields decrypted under prefixed names when asked, and still no other protected field', async () => {
      await createAda()

      const csv = await exportFile('format=csv&confidential=include')
      const ndjson = await exportFile('format=ndjson&confidential=include')

      expect(csv.split('\r\n')[0].split(',')).toEqual(INCLUDED_COLUMNS)
      const record = JSON.parse(ndjson.trim()) as Record<string, unknown>
      expect(Object.keys(record)).toEqual(INCLUDED_COLUMNS)
      expect(record).toMatchObject({ 'confidential:email': 'ada@example.com', 'confidential:salary': 4200 })
    })

    it('records the format, the narrowing, the row count and the aliases sent in clear, never a value', async () => {
      await createAda()
      const filters = encodeURIComponent(JSON.stringify([{ columnId: 'email', type: 'text', conditions: [{ op: 'eq', value: 'ada@example.com' }] }]))

      await exportFile(`format=csv&confidential=include&filters=${filters}`)

      const row = await exportLog()
      expect(row).toMatchObject({ entity_type: 'content', entity_id: 'transfer_people' })
      expect(JSON.parse(row!.details)).toEqual({ format: 'csv', filtered: true, count: 1, confidential: ['email', 'salary', 'born'] })
      expect(row!.details).not.toContain('example.com')
    })

    it('records an export without confidential fields as sending none in clear', async () => {
      await createAda()

      await exportFile('format=ndjson')

      const row = await exportLog()
      expect(JSON.parse(row!.details)).toEqual({ format: 'ndjson', filtered: false, count: 1, confidential: [] })
    })
  })
})
