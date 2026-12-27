// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — import integration tier.
 * Covers the full HTTP contract through the middleware chain against real D1 and real R2:
 * job creation, refusal ordering, multi-chunk continuation, insert-only semantics, and the
 * job-status authorization matrix. The chunk worker's own cursor/error-classification logic
 * is unit tested in `../../jobs/import-chunk.worker.test.ts` against a stubbed repository.
 * The presign leg needs S3 credentials the workers tier does not have; it is covered in the
 * forks tier by `apps/api/test/flow/flow-media-assets.test.ts`. Here the fixture is uploaded
 * directly to R2, mirroring the confirmed-skip documented for the import flow.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, RecordingIdGenerator, UUID_V4_PATTERN, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { contentImportJobs } from '../../jobs/import-chunk.worker'

const ADMIN_PREFIX = `imports/${CANONICAL_USERS.admin.id}/`
const MEDIA_BUCKET = (env as unknown as Record<string, R2Bucket>).MEDIA_BUCKET

describe('content slice — import integration (real D1, real R2)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: { MEDIA_BUCKET, IMPORT_CHUNK_ROWS: '2' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, jobs: contentImportJobs }),
    })
    // `import_jobs` comes from the migration, not from CANONICAL_SEEDS, so `resetContentTables`
    // never clears it — rows would otherwise leak between tests in this file (the pool isolates
    // D1 per FILE, not per test).
    await env.DB.prepare('DELETE FROM content_import_jobs').run()
    admin = await harness.asUser('admin')
  })

  async function jobRowCount(): Promise<number> {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM content_import_jobs').first<{ n: number }>()
    return row?.n ?? 0
  }

  describe('POST /api/content/:slug/import', () => {
    it('a 5-row NDJSON import spanning three chunks completes with every row inserted', async () => {
      const key = `${ADMIN_PREFIX}categories-5.ndjson`
      const body = ['A', 'B', 'C', 'D', 'E'].map((name) => JSON.stringify({ name })).join('\n') + '\n'
      await MEDIA_BUCKET.put(key, body)

      const response = await admin.post('/api/content/categories/import', { objectKey: key, format: 'ndjson' })

      expect(response.status).toBe(202)
      expect(response.headers.get('Location')).toMatch(/^\/api\/content\/import-jobs\/[^/]+$/)
      const { jobId } = await response.json<{ jobId: string }>()

      const status = await admin.get(`/api/content/import-jobs/${jobId}`)
      const statusBody = await status.json<{ state: string; rowsRead: number; totalRows: number; insertedRows: number; failedRows: number }>()
      expect(statusBody).toMatchObject({ state: 'completed', rowsRead: 5, totalRows: 5, insertedRows: 5, failedRows: 0 })

      const list = await admin.get('/api/content/categories')
      const items = await list.json<Array<{ data: { name: string } }>>()
      expect(items.map((item) => item.data.name).sort()).toEqual(['A', 'B', 'C', 'D', 'E'])

      const head = await MEDIA_BUCKET.head(key)
      expect(head).toBeNull()
    })

    // Without a QUEUE binding the job runs in-process, on the context the queue middleware builds for it.
    it('a job run by the in-memory queue mints its entry ids with the injected id generator', async () => {
      __resetSeedRegistryCache()
      const idGenerator = new RecordingIdGenerator()
      const recording = await createTestHarness({
        db: env.DB,
        env: { MEDIA_BUCKET },
        createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, jobs: contentImportJobs, idGenerator }),
      })
      const key = `${ADMIN_PREFIX}categories-ids.csv`
      await MEDIA_BUCKET.put(key, 'name\r\nAlpha\r\nBeta\r\n')
      const importer = await recording.asUser('admin')

      const response = await importer.post('/api/content/categories/import', { objectKey: key, format: 'csv' })

      expect(response.status).toBe(202)
      const { results } = await env.DB.prepare('SELECT id FROM content_categories').all<{ id: string }>()
      expect(results).toHaveLength(2)
      expect(idGenerator.minted).toEqual(expect.arrayContaining(results.map((row) => row.id)))
    })

    it('a CSV import against the flat canonical seed inserts its rows', async () => {
      const key = `${ADMIN_PREFIX}categories.csv`
      await MEDIA_BUCKET.put(key, 'name\r\nAlpha\r\nBeta\r\n')

      const response = await admin.post('/api/content/categories/import', { objectKey: key, format: 'csv' })

      expect(response.status).toBe(202)
      const { jobId } = await response.json<{ jobId: string }>()
      const status = await admin.get(`/api/content/import-jobs/${jobId}`)
      expect((await status.json<{ insertedRows: number }>()).insertedRows).toBe(2)
    })

    it('a CSV import against a seed with a relation branch is refused before any job row is created', async () => {
      const key = `${ADMIN_PREFIX}posts.csv`
      await MEDIA_BUCKET.put(key, 'title\r\nOne\r\n')
      const before = await jobRowCount()

      const response = await admin.post('/api/content/posts/import', { objectKey: key, format: 'csv' })

      expect(response.status).toBe(400)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/content-csv-requires-flat-seed')
      expect(await jobRowCount()).toBe(before)
    })

    it('an unsupported format value is refused with content-invalid-import-format', async () => {
      const response = await admin.post('/api/content/categories/import', { objectKey: `${ADMIN_PREFIX}whatever`, format: 'xml' })

      expect(response.status).toBe(400)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/content-invalid-import-format')
    })

    it('a body that is not JSON is refused 400 content-invalid-json and no job row is created', async () => {
      const before = await jobRowCount()

      const response = await admin.post('/api/content/categories/import', undefined, { body: '{not json' })

      expect(response.status).toBe(400)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/content-invalid-json')
      expect(await jobRowCount()).toBe(before)
    })

    it('a JSON body that is not an object is read as empty and refused for its missing objectKey', async () => {
      const before = await jobRowCount()

      const response = await admin.post('/api/content/categories/import', null)

      expect(response.status).toBe(400)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/content-import-object-key-required')
      expect(await jobRowCount()).toBe(before)
    })

    it('an unknown seed answers 404 content-seed-not-found before the body is read', async () => {
      // Regression guard: the seed lookup is a middleware ahead of zodJson, as it was a step ahead of the body read.
      const response = await admin.post('/api/content/no-such-seed/import', undefined, { body: '{not json' })

      expect(response.status).toBe(404)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/content-seed-not-found')
    })

    it('a media-library key is refused with 403 and the object survives', async () => {
      const key = '1700000000-abcd1234-photo.png'
      await MEDIA_BUCKET.put(key, 'binary')
      const before = await jobRowCount()

      const response = await admin.post('/api/content/categories/import', { objectKey: key, format: 'ndjson' })

      expect(response.status).toBe(403)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/content-import-object-forbidden')
      expect(await jobRowCount()).toBe(before)
      expect(await MEDIA_BUCKET.head(key)).not.toBeNull()
    })

    it("another user's import-prefixed key is refused with 403 and the object survives", async () => {
      const key = `imports/${CANONICAL_USERS.editor.id}/1700000000-abcd1234-rows.ndjson`
      await MEDIA_BUCKET.put(key, '{"name":"A"}\n')

      const response = await admin.post('/api/content/categories/import', { objectKey: key, format: 'ndjson' })

      expect(response.status).toBe(403)
      expect(await MEDIA_BUCKET.head(key)).not.toBeNull()
    })

    it("an own import-prefixed key is accepted", async () => {
      const key = `${ADMIN_PREFIX}own.ndjson`
      await MEDIA_BUCKET.put(key, '{"name":"A"}\n')

      const response = await admin.post('/api/content/categories/import', { objectKey: key, format: 'ndjson' })

      expect(response.status).toBe(202)
    })

    it('an unknown objectKey is refused with 404 and no job row is created', async () => {
      const before = await jobRowCount()

      const response = await admin.post('/api/content/categories/import', { objectKey: `${ADMIN_PREFIX}no-such-key`, format: 'ndjson' })

      expect(response.status).toBe(404)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/content-import-object-not-found')
      expect(await jobRowCount()).toBe(before)
    })

    it('an object over IMPORT_MAX_BYTES is refused with 413 and no job row is created', async () => {
      const capHarness = await createTestHarness({
        db: env.DB,
        env: { MEDIA_BUCKET, IMPORT_MAX_BYTES: '10' },
        createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, jobs: contentImportJobs }),
      })
      const capAdmin = await capHarness.asUser('admin')
      const key = `${ADMIN_PREFIX}too-large.ndjson`
      await MEDIA_BUCKET.put(key, JSON.stringify({ name: 'This line is longer than ten bytes' }) + '\n')
      const before = await jobRowCount()

      const response = await capAdmin.post('/api/content/categories/import', { objectKey: key, format: 'ndjson' })

      expect(response.status).toBe(413)
      const body = await response.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/content-import-file-too-large')
      expect(await jobRowCount()).toBe(before)
    })

    it('a row missing a required branch is counted failed while sibling rows still insert', async () => {
      const key = `${ADMIN_PREFIX}categories-mixed.ndjson`
      const body = [JSON.stringify({}), JSON.stringify({ name: 'Valid' })].join('\n') + '\n'
      await MEDIA_BUCKET.put(key, body)

      const response = await admin.post('/api/content/categories/import', { objectKey: key, format: 'ndjson' })
      const { jobId } = await response.json<{ jobId: string }>()

      const status = await admin.get(`/api/content/import-jobs/${jobId}`)
      const statusBody = await status.json<{ insertedRows: number; failedRows: number }>()
      expect(statusBody).toMatchObject({ insertedRows: 1, failedRows: 1 })
    })

    it('a row carrying an id does not overwrite an existing entry — it is inserted as a new entry with a fresh id', async () => {
      const existing = await admin.post('/api/content/categories', { name: 'Existing' })
      const { id: existingId } = await existing.json<{ id: string }>()
      const key = `${ADMIN_PREFIX}categories-with-id.ndjson`
      await MEDIA_BUCKET.put(key, JSON.stringify({ id: existingId, name: 'Imported' }) + '\n')

      const response = await admin.post('/api/content/categories/import', { objectKey: key, format: 'ndjson' })
      const { jobId } = await response.json<{ jobId: string }>()
      await admin.get(`/api/content/import-jobs/${jobId}`)

      // Regression guard for insert-only: toImportPayload drops `id`, so a client-supplied id
      // in the file can never overwrite an existing entry.
      const untouched = await admin.get(`/api/content/categories/${existingId}`)
      expect((await untouched.json<{ data: { name: string } }>()).data.name).toBe('Existing')

      const list = await admin.get('/api/content/categories')
      const items = await list.json<Array<{ id: string; data: { name: string } }>>()
      const imported = items.find((item) => item.data.name === 'Imported')
      expect(imported?.id).toMatch(UUID_V4_PATTERN)
      expect(imported?.id).not.toBe(existingId)
    })
  })

  describe('GET /api/content/import-jobs/:id', () => {
    async function createJob(): Promise<string> {
      const key = `${ADMIN_PREFIX}status-${crypto.randomUUID()}.ndjson`
      await MEDIA_BUCKET.put(key, JSON.stringify({ name: 'Status Fixture' }) + '\n')
      const response = await admin.post('/api/content/categories/import', { objectKey: key, format: 'ndjson' })
      return (await response.json<{ jobId: string }>()).jobId
    }

    it('the job-status authorization matrix: creator, scoped grantee and unrelated caller resolve as expected; an unknown id is 404', async () => {
      const jobId = await createJob()

      // Scoped to 'categories' — the job's own target seed — never globally, so a 200 for
      // this caller proves the handler's scope check rather than a coarse
      // "holds content:create somewhere" gate.
      const rolesResponse = await admin.get('/api/rbac/roles')
      const { roles } = await rolesResponse.json<{ roles: Array<{ id: string; name: string }> }>()
      const superAdminRole = roles.find((role) => role.name === 'SuperAdmin')
      if (!superAdminRole) throw new Error('expected the seeded SuperAdmin role to exist')
      await admin.post('/api/rbac/assignments', {
        userId: CANONICAL_USERS.editor.id,
        roleId: superAdminRole.id,
        scope: 'categories',
      })

      const cases: Array<{ client: () => Promise<TestClient>; path: string; expectedStatus: number }> = [
        { client: async () => admin, path: `/api/content/import-jobs/${jobId}`, expectedStatus: 200 },
        { client: () => harness.asUser('editor'), path: `/api/content/import-jobs/${jobId}`, expectedStatus: 200 },
        { client: () => harness.asUser('viewer'), path: `/api/content/import-jobs/${jobId}`, expectedStatus: 403 },
        { client: async () => admin, path: '/api/content/import-jobs/00000000-0000-4000-8000-000000000000', expectedStatus: 404 },
      ]

      for (const testCase of cases) {
        const client = await testCase.client()
        const response = await client.get(testCase.path)
        expect(response.status).toBe(testCase.expectedStatus)
      }
    })
  })
})
