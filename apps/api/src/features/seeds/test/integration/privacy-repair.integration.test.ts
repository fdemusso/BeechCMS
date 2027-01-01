// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Seeds slice — integration tier.
 * The privacy repair of rows stored before their field was encrypted or hashed, on real D1 with the real
 * privacy service. The job is driven step by step, as the queue consumer drives it.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import {
  defineSeed,
  PrivacyService,
  SystemClock,
  SystemIdGenerator,
  type Branch,
  type IPrivacyService,
  type PrivacyRepairJob,
  type Seed,
} from '@beechcms/core'
import { createTestHarness, installLegacyColumn, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { D1PrivacyRepairRepository } from '../../../../shared/db/repositories/privacy-repair.repository.d1'
import { D1SeedRepository } from '../../../../shared/db/repositories/seed.repository.d1'
import { D1SchemaMutator } from '../../../../shared/db/migrations/schema-mutator.d1'
import { runPrivacyRepairStep } from '../../privacy-repair'
import { resumePrivacyRepairs } from '../../privacy-repair.worker'

const MASTER_KEY = 'repair-integration-master-key'
const SLUG = 'repair_people'
const LIVE = `content_${SLUG}`
const DRAFTS = `${LIVE}_drafts`
const COLUMNS = 'slug, email, salary, pin, code, updated_at'

const plainBranches: Branch[] = [
  { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
  { id: 'br_02', alias: 'email', label: 'Email', type: 'text' },
  { id: 'br_03', alias: 'salary', label: 'Salary', type: 'number' },
  { id: 'br_04', alias: 'pin', label: 'Pin', type: 'text' },
  { id: 'br_05', alias: 'code', label: 'Code', type: 'text' },
  { id: 'br_06', alias: 'card', label: 'Card', type: 'text', policies: { visibility: 'masked' } },
  { id: 'br_07', alias: 'member', label: 'Member', type: 'boolean' },
  { id: 'br_08', alias: 'mentor', label: 'Mentor', type: 'relation', targetSeed: SLUG },
  { id: 'br_09', alias: 'friends', label: 'Friends', type: 'relation', targetSeed: SLUG, multiple: true, onDelete: 'CASCADE' },
]

const PROTECTION: Record<string, Branch['policies']> = {
  email: { classification: 'confidential', filter: true },
  salary: { classification: 'confidential', filter: true },
  pin: { classification: 'restricted' },
  code: { classification: 'confidential', filter: true, unique: true },
  member: { classification: 'confidential', filter: true },
}

const plainSeed = defineSeed({
  slug: SLUG, label: 'People', displayNameAlias: 'title', allowDrafts: true, branches: plainBranches,
})

const protectedSeed: Seed = {
  ...plainSeed,
  branches: plainBranches.map(branch => ({ ...branch, ...(PROTECTION[branch.alias] ? { policies: PROTECTION[branch.alias] } : {}) })),
}

const ada = { title: 'Ada', email: 'ada@example.com', salary: 5200, pin: '1234', code: 'A-1' }

type StoredRow = Record<string, string | number | null>

describe('seeds slice — privacy repair (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let repository: D1PrivacyRepairRepository
  const privacy = new PrivacyService(MASTER_KEY)

  beforeEach(async () => {
    const relations = [`rel_${SLUG}_friends_drafts`, `rel_${SLUG}_friends`]
    for (const table of [`fts_${SLUG}`, `vector_${SLUG}`, ...relations, DRAFTS, LIVE]) {
      await env.DB.prepare(`DROP TABLE IF EXISTS ${table}`).run()
    }
    await env.DB.prepare('DELETE FROM privacy_repair_jobs').run()
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [plainSeed],
      // The bucket holds the deletion ledger a purge writes to.
      env: { PRIVACY_MASTER_KEY: MASTER_KEY, MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET },
      createApp: authProviders => createBeechApp({ seeds: [], authProviders }),
    })
    // The harness provisions definitions as manifest-owned; the schema routes change runtime ones.
    await env.DB.prepare(`UPDATE seeds SET source = 'runtime' WHERE slug = ?`).bind(SLUG).run()
    admin = await harness.asUser('admin')
    repository = new D1PrivacyRepairRepository(env.DB)
  })

  async function createPerson(body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(`/api/content/${SLUG}`, body)
    expect(created.status).toBe(201) // precondition
    return (await created.json<{ id: string }>()).id
  }

  /** Changes the definition as an admin does, leaving the rows as they were written. */
  async function protectFields(definition: Seed = protectedSeed): Promise<void> {
    const applied = await admin.put(`/api/seeds/${SLUG}`, definition)
    expect(applied.status).toBe(200) // precondition
    await env.DB.prepare('DELETE FROM privacy_repair_jobs').run()
    __resetSeedRegistryCache()
  }

  async function startRepair(dryRun = false): Promise<string> {
    const response = await admin.post(`/api/seeds/${SLUG}/privacy-repair`, { dryRun })
    expect(response.status).toBe(202) // precondition
    return (await response.json<{ jobId: string }>()).jobId
  }

  function step(jobId: string, privacyService: IPrivacyService = privacy): Promise<boolean> {
    return runPrivacyRepairStep(jobId, {
      repository,
      seedRepository: new D1SeedRepository(env.DB),
      schemaMutator: new D1SchemaMutator(env.DB),
      privacyService,
      clock: SystemClock,
      idGenerator: SystemIdGenerator,
    })
  }

  async function drain(jobId: string, privacyService: IPrivacyService = privacy): Promise<PrivacyRepairJob> {
    for (let steps = 0; steps < 30; steps++) {
      if (!(await step(jobId, privacyService))) break
    }
    return (await repository.get(jobId))!
  }

  async function repair(dryRun = false): Promise<PrivacyRepairJob> {
    return drain(await startRepair(dryRun))
  }

  /** The real privacy service with something happening right before each value is encrypted. */
  function intercepting(before: () => Promise<void>): IPrivacyService {
    return {
      encrypt: async plaintext => { await before(); return privacy.encrypt(plaintext) },
      decrypt: ciphertext => privacy.decrypt(ciphertext),
      hash: plaintext => privacy.hash(plaintext),
    }
  }

  async function live(id: string): Promise<StoredRow> {
    return (await env.DB.prepare(`SELECT *, ${COLUMNS} FROM ${LIVE} WHERE id = ?`).bind(id).first<StoredRow>())!
  }

  async function draft(id: string): Promise<StoredRow> {
    return (await env.DB.prepare(`SELECT * FROM ${DRAFTS} WHERE entry_id = ?`).bind(id).first<StoredRow>())!
  }

  async function everyRow(): Promise<unknown[]> {
    const [rows, drafts] = await env.DB.batch([
      env.DB.prepare(`SELECT * FROM ${LIVE} ORDER BY id`),
      env.DB.prepare(`SELECT * FROM ${DRAFTS} ORDER BY entry_id`),
    ])
    return [rows.results, drafts.results]
  }

  describe('POST /api/seeds/:slug/privacy-repair', () => {
    it('seals the rows in clear of the content table, the drafts and the Trash', async () => {
      const id = await createPerson(ada)
      const trashed = await createPerson({ ...ada, title: 'Grace', email: 'grace@example.com', code: 'G-1' })
      expect((await admin.put(`/api/content/${SLUG}/${id}/draft`, { email: 'ada@work.test' })).status).toBe(200)
      expect((await admin.delete(`/api/content/${SLUG}/${trashed}`)).status).toBe(200)
      await protectFields()
      const before = await live(id)

      const job = await repair()

      expect(job.phase).toBe('done')
      const stored = await live(id)
      expect(String(stored.email)).toMatch(/^v1:/)
      expect(await privacy.decrypt(String(stored.email))).toBe(ada.email)
      expect(await privacy.decrypt(String(stored.salary))).toBe('5200')
      expect(stored.email_bidx).toBe(await privacy.hash(ada.email))
      expect(stored.salary_bidx).toBe(await privacy.hash('5200'))
      expect(stored.pin).toBe(await privacy.hash(ada.pin))
      // A repair is not an edit: a client holding the old version can still save over it.
      expect(stored.updated_at).toBe(before.updated_at)
      expect(await privacy.decrypt(String((await draft(id)).email))).toBe('ada@work.test')
      expect((await draft(id)).email_bidx).toBe(await privacy.hash('ada@work.test'))
      expect(await privacy.decrypt(String((await live(trashed)).email))).toBe('grace@example.com')
    })

    it('makes the repaired values readable and filterable again', async () => {
      const id = await createPerson(ada)
      await createPerson({ ...ada, title: 'Grace', email: 'grace@example.com', code: 'G-1' })
      await protectFields()

      await repair()

      const filters = encodeURIComponent(JSON.stringify([
        { columnId: 'email', type: 'text', conditions: [{ op: 'eq', value: ada.email }] },
      ]))
      const response = await admin.get(`/api/content/${SLUG}?filters=${filters}`)
      expect(response.status).toBe(200)
      const { items } = await response.json<{ items: Array<{ id: string; data: { email: string } }> }>()
      expect(items.map(item => [item.id, item.data.email])).toEqual([[id, ada.email]])
    })

    it('changes nothing when run a second time', async () => {
      await createPerson(ada)
      await protectFields()
      await repair()
      const repaired = await everyRow()

      const job = await repair()

      expect(job.phase).toBe('done')
      expect(job.updatedCount).toBe(0)
      expect(await everyRow()).toEqual(repaired)
    })

    it('finishes the rows of a step that stopped halfway', async () => {
      const ids: string[] = []
      for (let i = 0; i < 30; i++) ids.push(await createPerson({ title: `P${i}`, email: `p${i}@example.com` }))
      await protectFields()
      const jobId = await startRepair()
      let writes = 0
      const dying = intercepting(async () => {
        if (++writes > 10) throw new Error('worker evicted')
      })
      // The key check, the empty drafts, then the live page that dies.
      await step(jobId, dying)
      await step(jobId, dying)
      await expect(step(jobId, dying)).rejects.toThrow('worker evicted')

      const job = await drain(jobId)

      expect(job.phase).toBe('done')
      const clear = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${LIVE} WHERE email NOT LIKE 'v1:%' OR email_bidx IS NULL`)
        .first<{ n: number }>()
      expect(clear?.n).toBe(0)
      expect((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${LIVE}`).first<{ n: number }>())?.n).toBe(ids.length)
    })

    it('advances a pending job one step on each cron tick', async () => {
      const id = await createPerson(ada)
      await protectFields()
      const jobId = await startRepair()

      // The key check, the drafts, the live rows and the full-text rebuild.
      for (let tick = 0; tick < 4; tick++) await resumePrivacyRepairs(env.DB, privacy, null)

      expect((await repository.get(jobId))?.phase).toBe('done')
      expect(String((await live(id)).email)).toMatch(/^v1:/)
    })

    it('keeps a value written while the repair was running', async () => {
      const id = await createPerson(ada)
      await protectFields()
      const jobId = await startRepair()
      let written = false
      const racing = intercepting(async () => {
        if (written) return
        written = true
        expect((await admin.put(`/api/content/${SLUG}/${id}`, { email: 'new@example.com' })).status).toBe(200)
      })

      const job = await drain(jobId, racing)

      expect(job.phase).toBe('done')
      expect(await privacy.decrypt(String((await live(id)).email))).toBe('new@example.com')
      expect(job.report.issues.skipped?.entries).toEqual([{ id, alias: 'email', table: 'live' }])
    })

    it('seals a duplicate of a unique value without its lookup index and reports the entry', async () => {
      const old = await createPerson(ada)
      await protectFields()
      // Written after the change, so it holds the index the old row is about to ask for.
      await createPerson({ title: 'Twin', code: ada.code })

      const job = await repair()

      expect(job.phase).toBe('done')
      expect(await privacy.decrypt(String((await live(old)).code))).toBe(ada.code)
      expect((await live(old)).code_bidx).toBeNull()
      expect(job.report.issues.collision?.entries).toEqual([{ id: old, alias: 'code', table: 'live' }])
    })

    it('touches no row when the key does not open the ciphertext already stored', async () => {
      await createPerson(ada)
      await protectFields()
      await createPerson({ title: 'Grace', email: 'grace@example.com' })
      const before = await everyRow()
      const jobId = await startRepair()

      const job = await drain(jobId, new PrivacyService('another-master-key'))

      expect(job).toMatchObject({ phase: 'failed', error: 'wrong_key', updatedCount: 0 })
      expect(await everyRow()).toEqual(before)
    })

    it('reports unreadable values, exposed slugs and stored masks by id and alias, without any value', async () => {
      const id = await createPerson({ ...ada, title: 'Zed', slug: 'adaexamplecom' })
      const broken = await createPerson({ title: 'Broken' })
      await protectFields()
      await env.DB.prepare(`UPDATE ${LIVE} SET email = 'v1:not-a-ciphertext' WHERE id = ?`).bind(broken).run()
      // The API refuses the mask now: only a row written by an earlier version holds it.
      await env.DB.prepare(`UPDATE ${LIVE} SET card = '••••••••' WHERE id = ?`).bind(id).run()

      const job = await repair()

      expect(job.report.issues.slug_exposure?.entries).toEqual([{ id, alias: 'email', table: 'live' }])
      expect(job.report.issues.masked_value?.entries).toEqual([{ id, alias: 'card', table: 'live' }])
      expect(job.report.issues.unreadable?.entries).toEqual([{ id: broken, alias: 'email', table: 'live' }])
      expect((await live(broken)).email).toBe('v1:not-a-ciphertext')
      expect((await live(id)).slug).toBe('adaexamplecom')
      const report = JSON.stringify(job.report)
      for (const value of [ada.email, 'example', ada.pin, ada.code, 'not-a-ciphertext', '••••']) {
        expect(report).not.toContain(value)
      }
    })

    it('reports what a dry run would change and writes nothing', async () => {
      await createPerson(ada)
      await protectFields()
      const before = await everyRow()

      const job = await repair(true)

      expect(job).toMatchObject({ phase: 'done', dryRun: true, updatedCount: 1 })
      expect(job.report.fields.email).toEqual({ encrypted: 1, hashed: 0, indexed: 1, unindexed: 0 })
      expect(job.report.fields.pin).toEqual({ encrypted: 0, hashed: 1, indexed: 0, unindexed: 0 })
      expect(await everyRow()).toEqual(before)
    })

    it('removes the lookup index of a field that is no longer filterable', async () => {
      await protectFields()
      const id = await createPerson(ada)
      await protectFields({
        ...protectedSeed,
        branches: protectedSeed.branches.map(b => (b.alias === 'email' ? { ...b, policies: { classification: 'confidential', filter: false } } : b)),
      })

      await repair()

      expect((await live(id)).email_bidx).toBeNull()
    })

    it('answers 409 while a repair of the seed is pending', async () => {
      await startRepair()

      const response = await admin.post(`/api/seeds/${SLUG}/privacy-repair`, {})

      expect(response.status).toBe(409)
      expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM privacy_repair_jobs').first<{ n: number }>())?.n).toBe(1)
    })

    it('answers 503 when the worker has no key', async () => {
      const keyless = await harness.asUser('admin', { env: { PRIVACY_MASTER_KEY: undefined } })

      const response = await keyless.post(`/api/seeds/${SLUG}/privacy-repair`, {})

      expect(response.status).toBe(503)
    })

    it('answers 403 to a user without manage_seeds', async () => {
      const editor = await harness.asUser('editor')

      const response = await editor.post(`/api/seeds/${SLUG}/privacy-repair`, {})

      expect(response.status).toBe(403)
      expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM privacy_repair_jobs').first<{ n: number }>())?.n).toBe(0)
    })
  })

  describe('a protected boolean', () => {
    async function schemaObjects(): Promise<unknown[]> {
      const objects = await env.DB.prepare(
        `SELECT type, name, tbl_name FROM sqlite_master WHERE tbl_name IN (?, ?) AND type IN ('index', 'trigger') ORDER BY name`,
      ).bind(LIVE, DRAFTS).all()
      return objects.results
    }

    async function tableSql(table: string): Promise<string> {
      return (await env.DB.prepare('SELECT sql FROM sqlite_master WHERE name = ?').bind(table).first<{ sql: string }>())!.sql
    }

    async function arrangeMembers(): Promise<{ ada: string; grace: string }> {
      // Earlier versions checked the value in the column itself.
      for (const table of [LIVE, DRAFTS]) {
        await installLegacyColumn(env.DB, table, 'member', 'INTEGER CHECK (member IN (0, 1))')
      }
      await protectFields(plainSeed)
      const first = await createPerson({ ...ada, member: true })
      const second = await createPerson({ title: 'Grace', member: false, mentor: first, friends: [first] })
      expect((await admin.put(`/api/content/${SLUG}/${first}/draft`, { member: false })).status).toBe(200)
      await protectFields()
      return { ada: first, grace: second }
    }

    it('frees the column from its value check and keeps rows, relations, indexes and triggers', async () => {
      const ids = await arrangeMembers()
      const before = await schemaObjects()

      const job = await repair()

      expect(job.phase).toBe('done')
      expect(job.report.rebuiltColumns).toEqual([`${LIVE}.member`, `${DRAFTS}.member`])
      expect(await tableSql(LIVE)).not.toContain('IN (0, 1)')
      expect(await tableSql(DRAFTS)).not.toContain('IN (0, 1)')
      expect(await schemaObjects()).toEqual(before)
      expect(await privacy.decrypt(String((await live(ids.ada)).member))).toBe('1')
      expect(await privacy.decrypt(String((await live(ids.grace)).member))).toBe('0')
      expect(await privacy.decrypt(String((await draft(ids.ada)).member))).toBe('0')
      expect((await live(ids.grace)).mentor).toBe(ids.ada)
      const friends = await env.DB.prepare(`SELECT parent_id, target_id FROM rel_${SLUG}_friends`).all()
      expect(friends.results).toEqual([{ parent_id: ids.grace, target_id: ids.ada }])
    })

    it('accepts writes once repaired', async () => {
      await arrangeMembers()
      await repair()

      const response = await admin.post(`/api/content/${SLUG}`, { title: 'Alan', member: true })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      expect(await privacy.decrypt(String((await live(id)).member))).toBe('1')
    })

    it('leaves the schema as it is on a dry run and names the columns', async () => {
      await arrangeMembers()

      const job = await repair(true)

      expect(job.report.rebuiltColumns).toEqual([`${LIVE}.member`, `${DRAFTS}.member`])
      expect(await tableSql(LIVE)).toContain('member IN (0, 1)')
    })
  })

  describe('a change of classification', () => {
    async function schemaVersion(): Promise<number> {
      const planned = await admin.post(`/api/seeds/${SLUG}/mcp-plan`, { candidate: plainSeed })
      return (await planned.json<{ expectedVersion: number }>()).expectedVersion
    }

    it('queues the repair of the rows already stored', async () => {
      const id = await createPerson(ada)

      const response = await admin.put(`/api/seeds/${SLUG}`, protectedSeed)

      expect(response.status).toBe(200)
      const job = await drain((await repository.getActiveBySlug(SLUG))!.id)
      expect(job).toMatchObject({ phase: 'done', dryRun: false })
      expect(await privacy.decrypt(String((await live(id)).email))).toBe(ada.email)
    })

    it('queues it for a change applied through mcp-apply', async () => {
      await createPerson(ada)
      const expectedVersion = await schemaVersion()

      const response = await admin.post(`/api/seeds/${SLUG}/mcp-apply`, { candidate: protectedSeed, expectedVersion })

      expect(response.status).toBe(200)
      expect(await repository.getActiveBySlug(SLUG)).toMatchObject({ phase: 'ddl', slug: SLUG })
    })

    it('queues nothing for a change that leaves storage as it was', async () => {
      await createPerson(ada)

      const response = await admin.put(`/api/seeds/${SLUG}`, { ...plainSeed, label: 'Contacts' })

      expect(response.status).toBe(200)
      expect(await repository.getLatestBySlug(SLUG)).toBeNull()
    })

    it('sends a running dry run back to the start as a real run', async () => {
      await createPerson(ada)
      const jobId = await startRepair(true)
      await step(jobId)

      await admin.put(`/api/seeds/${SLUG}`, protectedSeed)

      expect(await repository.get(jobId)).toMatchObject({ phase: 'ddl', dryRun: false, cursor: '' })
      expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM privacy_repair_jobs').first<{ n: number }>())?.n).toBe(1)
    })

    it.each([
      ['a hashed field made confidential', 'pin', { classification: 'confidential' }],
      ['a hashed field made public', 'pin', { classification: 'public' }],
      ['an encrypted field made internal', 'email', { classification: 'internal' }],
    ] as const)('refuses %s and keeps the definition', async (_case, alias, policies) => {
      await protectFields()
      const downgraded = {
        ...protectedSeed,
        branches: protectedSeed.branches.map(b => (b.alias === alias ? { ...b, policies } : b)),
      }

      const response = await admin.put(`/api/seeds/${SLUG}`, downgraded)

      expect(response.status).toBe(422)
      const stored = await env.DB.prepare('SELECT definition FROM seeds WHERE slug = ?').bind(SLUG).first<{ definition: string }>()
      expect((JSON.parse(stored!.definition) as Seed).branches.find(b => b.alias === alias)?.policies).toEqual(PROTECTION[alias])
    })

    it('plans a downgrade as not applicable', async () => {
      await protectFields()

      const response = await admin.post(`/api/seeds/${SLUG}/mcp-plan`, { candidate: plainSeed })

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ applicable: false, statements: [] })
    })
  })

  describe('activity log titles', () => {
    const titleProtected: Seed = {
      ...plainSeed,
      branches: plainBranches.map(branch => (branch.alias === 'title' ? { ...branch, policies: { classification: 'confidential' } } : branch)),
    }

    async function logs(): Promise<Array<{ entity_id: string; action: string; details: string }>> {
      const rows = await env.DB
        .prepare(`SELECT entity_id, action, details FROM activity_logs WHERE entity_type = 'content' ORDER BY rowid`)
        .all<{ entity_id: string; action: string; details: string }>()
      return rows.results
    }

    // The log outlives the tables each test drops.
    beforeEach(async () => {
      await env.DB.prepare('DELETE FROM activity_logs').run()
    })

    /** One entry that stays and one purged, whose log rows are all that is left of it. */
    async function writeHistory(): Promise<string> {
      const id = await createPerson(ada)
      const purged = await createPerson({ ...ada, title: 'Grace', code: 'G-1' })
      expect((await admin.put(`/api/content/${SLUG}/${id}/draft`, { title: 'Ada L' })).status).toBe(200)
      expect((await admin.delete(`/api/content/${SLUG}/${purged}`)).status).toBe(200)
      expect((await admin.delete(`/api/content/${SLUG}/${purged}?purge=true`)).status).toBe(200)
      return id
    }

    it('replaces the stored titles with the entry id once the title is protected, and keeps every row', async () => {
      await writeHistory()
      const before = await logs()
      await protectFields(titleProtected)

      const job = await repair()

      expect(job.report.redactedLogTitles).toBe(before.length)
      const after = await logs()
      expect(after.map(row => JSON.parse(row.details))).toEqual(
        before.map(row => ({ ...JSON.parse(row.details), title: row.entity_id })),
      )
    })

    it('counts them on a dry run and changes nothing', async () => {
      await writeHistory()
      const before = await logs()
      await protectFields(titleProtected)

      const job = await repair(true)

      expect(job.report.redactedLogTitles).toBe(before.length)
      expect(await logs()).toEqual(before)
    })

    it('keeps the titles of a content type whose title is not protected', async () => {
      await writeHistory()
      const before = await logs()
      await protectFields()

      await repair()

      expect(await logs()).toEqual(before)
    })
  })

  describe('GET /api/seeds/:slug/privacy-repair', () => {
    it('returns the latest job with its report', async () => {
      await createPerson(ada)
      await protectFields()
      const jobId = await startRepair()
      await drain(jobId)

      const response = await admin.get(`/api/seeds/${SLUG}/privacy-repair`)

      expect(response.status).toBe(200)
      const body = await response.json<PrivacyRepairJob>()
      expect(body).toMatchObject({ id: jobId, slug: SLUG, phase: 'done', dryRun: false, scannedCount: 1, updatedCount: 1 })
    })

    it('answers 404 for a seed never repaired', async () => {
      const response = await admin.get(`/api/seeds/${SLUG}/privacy-repair`)

      expect(response.status).toBe(404)
    })
  })
})
