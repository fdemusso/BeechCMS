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
import { PrivacyService, defineSeed } from '@beechcms/core'
import { CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { contentImportJobs } from '../../jobs/import-chunk.worker'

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

interface StoredPerson {
  title: string
  email: string | null
  email_bidx: string | null
  salary: string | null
  born: string | null
  pin: string | null
}

interface ImportStatus {
  state: string
  insertedRows: number
  failedRows: number
  errors: Array<{ row: number; code: string; field?: string }>
}

describe('content slice — protected fields in export and import (real D1)', () => {
  const privacy = new PrivacyService(MASTER_KEY)
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [people],
      env: { PRIVACY_MASTER_KEY: MASTER_KEY, MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, jobs: contentImportJobs }),
    })
    await env.DB.prepare("DELETE FROM activity_logs WHERE action = 'export'").run()
    await env.DB.prepare('DELETE FROM content_import_jobs').run()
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

  async function importFile(format: 'csv' | 'ndjson', body: string, client: TestClient = admin): Promise<ImportStatus> {
    const key = `imports/${CANONICAL_USERS.admin.id}/people.${format}`
    await MEDIA_BUCKET.put(key, body)
    const response = await client.post('/api/content/transfer_people/import', { objectKey: key, format })
    expect(response.status).toBe(202)
    const { jobId } = await response.json<{ jobId: string }>()
    return (await client.get(`/api/content/import-jobs/${jobId}`)).json<ImportStatus>()
  }

  async function storedPeople(): Promise<StoredPerson[]> {
    const { results } = await env.DB
      .prepare('SELECT title, email, email_bidx, salary, born, pin FROM content_transfer_people ORDER BY title')
      .all<StoredPerson>()
    return results
  }

  /** The raw row holds the value only as ciphertext, under the index a filter for it would compute. */
  async function expectAdaStoredProtected(row: StoredPerson | undefined): Promise<void> {
    expect(row?.email).toMatch(/^v1:/)
    expect(await privacy.decrypt(row!.email!)).toBe(ADA.email)
    expect(row?.email_bidx).toBe(await privacy.hash(ADA.email))
    expect(await privacy.decrypt(row!.salary!)).toBe(String(ADA.salary))
    expect(await privacy.decrypt(row!.born!)).toBe(String(Date.parse(ADA.born) / 1000))
  }

  describe('POST /api/content/:slug/import', () => {
    it.each(['csv', 'ndjson'] as const)('takes back a %s export with its confidential fields and encrypts them again', async (format) => {
      await createAda()
      expect((await admin.post('/api/content/transfer_people', { title: 'Grace', slug: 'grace' })).status).toBe(201)
      const file = await exportFile(`format=${format}&confidential=include`)
      await env.DB.prepare('DELETE FROM content_transfer_people').run()

      const status = await importFile(format, file)

      expect(status).toMatchObject({ state: 'completed', insertedRows: 2, failedRows: 0, errors: [] })
      const [ada, grace] = await storedPeople()
      await expectAdaStoredProtected(ada)
      expect(grace).toMatchObject({ title: 'Grace', email: null, email_bidx: null, salary: null })
    })

    it('protects a field the schema protects even when the file names it without the prefix', async () => {
      const file = `title,email,salary,born,pin\r\nAda,${ADA.email},${ADA.salary},${ADA.born},${ADA.pin}\r\n`

      const status = await importFile('csv', file)

      expect(status).toMatchObject({ state: 'completed', insertedRows: 1, failedRows: 0, errors: [] })
      const [ada] = await storedPeople()
      await expectAdaStoredProtected(ada)
      expect(ada?.pin).toBe(await privacy.hash(ADA.pin))
    })

    it.each([
      ['a field that is not protected', 'title,confidential:note', 'confidential_prefix_not_allowed', 'note'],
      ['no field at all', 'title,confidential:ghost', 'confidential_prefix_not_allowed', 'ghost'],
      ['a field that also appears without it', 'title,email,confidential:email', 'duplicate_column', 'email'],
    ])('refuses a whole CSV file whose prefix names %s', async (_case, header, code, field) => {
      const cells = header.split(',').map((_column, index) => `v${index}`).join(',')

      const status = await importFile('csv', `${header}\r\n${cells}\r\n`)

      expect(status).toMatchObject({ state: 'failed', insertedRows: 0, errors: [{ row: 0, code, field }] })
      expect(await storedPeople()).toEqual([])
    })

    it('refuses only the NDJSON lines whose prefix does not fit the schema', async () => {
      const file = [
        { title: 'Ada', 'confidential:note': 'x' },
        { title: 'Bob', email: 'bob@example.com', 'confidential:email': 'bob@example.com' },
        { title: 'Cleo', 'confidential:email': 'cleo@example.com' },
      ].map((record) => JSON.stringify(record)).join('\n')

      const status = await importFile('ndjson', file)

      expect(status).toMatchObject({
        state: 'completed', insertedRows: 1, failedRows: 2,
        errors: [
          { row: 1, code: 'confidential_prefix_not_allowed', field: 'note' },
          { row: 2, code: 'duplicate_column', field: 'email' },
        ],
      })
      expect((await storedPeople()).map((row) => row.title)).toEqual(['Cleo'])
    })

    it('fails the job before the first row when protected fields have no master key', async () => {
      __resetSeedRegistryCache()
      const unconfigured = await createTestHarness({
        db: env.DB,
        seeds: [people],
        env: { MEDIA_BUCKET },
        createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, jobs: contentImportJobs }),
      })
      const client = await unconfigured.asUser('admin')

      const status = await importFile('csv', 'title\r\nAda\r\n', client)

      expect(status).toMatchObject({ state: 'failed', insertedRows: 0, errors: [{ row: 0, code: 'privacy_not_configured' }] })
      expect(await storedPeople()).toEqual([])
    })
  })
})
