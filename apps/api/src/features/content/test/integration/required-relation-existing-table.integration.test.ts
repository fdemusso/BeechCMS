// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. A content type created when a required relation still meant
 * `ON DELETE SET NULL`: its table keeps that foreign key, and deletion must behave as if it said
 * `RESTRICT`. Real D1 foreign keys, and the migration run against a stored definition.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { auditRelationStorage, defineSeed, introspectSeedDefinitions, type Branch } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const TITLE = { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true } as const

const clientSeed = defineSeed({
  slug: 'old_client',
  label: 'Old Client',
  labelPlural: 'Old Clients',
  displayNameAlias: 'title',
  branches: [TITLE],
})

const caseSeed = defineSeed({
  slug: 'old_case',
  label: 'Old Case',
  labelPlural: 'Old Cases',
  displayNameAlias: 'title',
  branches: [TITLE, { id: 'br_02', alias: 'client', label: 'Client', type: 'relation', targetSeed: 'old_client', requiredOnCreate: true }],
})

const migration = (env as unknown as { TEST_MIGRATIONS: { name: string; queries: string[] }[] }).TEST_MIGRATIONS
  .find(({ name }) => name.endsWith('_required_relation_delete_rule.sql'))

// `CREATE TABLE` made the column NOT NULL, `ADD COLUMN` left it nullable: both exist in the field.
describe.each(['NOT NULL', 'nullable'])('content slice — required relation on a %s SET NULL column (real D1)', (shape) => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [clientSeed, caseSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await rebuildWithOldRule()
    await harness.db.prepare('DELETE FROM content_old_client').run()
    admin = await harness.asUser('admin')
  })

  async function rebuildWithOldRule(): Promise<void> {
    const table = await harness.db.prepare("SELECT sql FROM sqlite_master WHERE name = 'content_old_case'").first<{ sql: string }>()
    const column = `client  TEXT${shape === 'NOT NULL' ? ' NOT NULL' : ''} REFERENCES content_old_client(id) ON DELETE SET NULL`
    const sql = table?.sql.replace(/client\s+TEXT.*ON DELETE (RESTRICT|SET NULL)/, column)
    if (!sql?.includes(column)) throw new Error('content_old_case has no client column to rewrite')
    await harness.db.batch([harness.db.prepare('DROP TABLE content_old_case'), harness.db.prepare(sql)])
  }

  async function createEntry(slug: string, body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(`/api/content/${slug}`, body)
    expect(created.status).toBe(201)
    return (await created.json<{ id: string }>()).id
  }

  async function storedClient(caseId: string): Promise<string | null> {
    const row = await harness.db.prepare('SELECT client FROM content_old_case WHERE id = ?').bind(caseId).first<{ client: string | null }>()
    return row?.client ?? null
  }

  it('refuses to trash the client while an active case points to it', async () => {
    const client = await createEntry('old_client', { title: 'Acme' })
    await createEntry('old_case', { title: 'Case', client })

    const response = await admin.delete(`/api/content/old_client/${client}`)

    expect(response.status).toBe(409)
    expect((await response.json<{ type: string }>()).type).toMatch(/relation-in-use$/)
  })

  it('refuses to purge the client while a trashed case points to it, and leaves the case whole', async () => {
    const client = await createEntry('old_client', { title: 'Acme' })
    const caseId = await createEntry('old_case', { title: 'Case', client })
    expect((await admin.delete(`/api/content/old_case/${caseId}`)).status).toBe(200)
    expect((await admin.delete(`/api/content/old_client/${client}`)).status).toBe(200)

    const response = await admin.delete(`/api/content/old_client/${client}?purge=true`)

    expect(response.status).toBe(409)
    const body = await response.json<{ errors: unknown[] }>()
    expect(body.errors).toEqual([expect.objectContaining({ field: 'old_case.client', references: { active: 0, trashed: 1 } })])
    expect(await storedClient(caseId)).toBe(client)
  })

  it('the storage audit does not report the old foreign key as drift', async () => {
    const executor = {
      all: async <T extends Record<string, unknown>>(sql: string) => (await harness.db.prepare(sql).all<T>()).results,
    }

    const findings = await auditRelationStorage(executor, await introspectSeedDefinitions(executor))

    expect(findings.filter(({ seed }) => seed === 'old_case')).toEqual([])
  })
})

describe('migration of stored required relations (real D1)', () => {
  let harness: TestHarness

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [clientSeed, caseSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
  })

  const relation = (id: string, alias: string, overrides: Partial<Branch>): Branch =>
    ({ id, alias, label: alias, type: 'relation', targetSeed: 'old_client', ...overrides })

  it('moves only an explicit SET NULL on a required single relation to RESTRICT, and refreshes the registry', async () => {
    const before = [
      TITLE,
      relation('br_02', 'client', { requiredOnCreate: true, onDelete: 'SET NULL' }),
      relation('br_03', 'referrer', { onDelete: 'SET NULL' }),
      relation('br_04', 'partner', { requiredOnCreate: true, onDelete: 'CASCADE' }),
      relation('br_05', 'watcher', { requiredOnCreate: true }),
      relation('br_06', 'friends', { multiple: true, requiredOnCreate: true, onDelete: 'RESTRICT' }),
    ]
    await harness.db.prepare("UPDATE seeds SET definition = json_set(definition, '$.branches', json(?)) WHERE slug = 'old_case'").bind(JSON.stringify(before)).run()
    const version = () => harness.db.prepare("SELECT CAST(value AS INTEGER) AS v FROM seed_meta WHERE id = 'registry_version'").first<{ v: number }>()
    const versionBefore = await version()

    for (const query of migration?.queries ?? []) await harness.db.prepare(query).run()

    const row = await harness.db.prepare("SELECT definition FROM seeds WHERE slug = 'old_case'").first<{ definition: string }>()
    const after = (JSON.parse(row?.definition ?? '{}') as { branches: Branch[] }).branches
    expect(after).toEqual(before.map((branch) => (branch.alias === 'client' ? { ...branch, onDelete: 'RESTRICT' } : branch)))
    expect((await version())?.v).toBe((versionBefore?.v ?? 0) + 1)
  })
})
