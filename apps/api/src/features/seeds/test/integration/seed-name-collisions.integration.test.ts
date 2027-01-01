// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Seeds slice — integration tier (real D1): slugs and aliases whose generated tables, columns and indexes meet.
 * A name is refused before any DDL runs, and deleting one seed or field never reaches the storage of another.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { SystemIdGenerator, UnconfiguredPrivacyService } from '@beechcms/core'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { D1SchemaMutator } from '../../../../shared/db/migrations/schema-mutator.d1'
import { D1MediaUsageRepository } from '../../../../shared/db/repositories/d1-media-usage.repository'
import { D1SeedRepository } from '../../../../shared/db/repositories/seed.repository.d1'
import { D1SeedMediaPurgeRepository } from '../../../../shared/db/repositories/seed-media-purge.repository.d1'
import { R2BucketAdapter } from '../../../../shared/storage/r2-bucket'
import { runSeedMediaPurgeStep } from '../../seed-media-purge'

interface ProblemBody {
  type: string
  detail: string
}

interface SeedRecordBody {
  definition: { branches: { id: string; alias: string }[] } & Record<string, unknown>
}

const MEDIA_BUCKET = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET

describe('seeds slice — colliding names (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
      env: { PRIVACY_MASTER_KEY: 'test-master-key-32-chars-minimum-1234567890', MEDIA_BUCKET },
    })
    admin = await harness.asUser('admin')
  })

  const title = { alias: 'title', label: 'Title', type: 'text', policies: { search: false, filter: false } }
  const notes = { alias: 'notes', label: 'Notes', type: 'text', policies: { search: true } }
  const secretEmail = { alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential', filter: true } }

  // D1 is shared by the whole file: every test names its own seeds.
  let counter = 0
  const uniqueSlug = (name: string) => `col_${name}_${++counter}`

  const postSeed = (slug: string, branches: object[], extra: Record<string, unknown> = {}) =>
    admin.post('/api/seeds', { slug, label: slug, branches, ...extra })

  async function createSeed(slug: string, branches: object[] = [title], extra: Record<string, unknown> = {}) {
    const response = await postSeed(slug, branches, extra)
    expect(response.status, await response.clone().text()).toBe(201)
  }

  async function definitionOf(slug: string) {
    return (await (await admin.get(`/api/seeds/${slug}`)).json<SeedRecordBody>()).definition
  }

  async function branchId(slug: string, alias: string) {
    return (await definitionOf(slug)).branches.find(branch => branch.alias === alias)!.id
  }

  async function createEntry(slug: string, data: Record<string, unknown>) {
    const response = await admin.post(`/api/content/${slug}`, data)
    expect(response.status, await response.clone().text()).toBe(201)
    return (await response.json<{ id: string }>()).id
  }

  async function columns(table: string) {
    const rows = await harness.db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    return rows.results.map(row => row.name)
  }

  async function count(table: string) {
    return (await harness.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n
  }

  async function expectRefused(response: Response) {
    expect(response.status, await response.clone().text()).toBe(422)
    const body = await response.json<ProblemBody>()
    expect(body.type).toMatch(/validation-failed$/)
    return body.detail
  }

  const confirmed = (confirm: string) => ({
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ confirm }),
  })

  async function purgeSeed(slug: string) {
    const accepted = await admin.delete(`/api/seeds/${slug}/hard`, confirmed(slug))
    expect(accepted.status, await accepted.clone().text()).toBe(202)
    const { jobId } = await accepted.json<{ jobId: string }>()
    let more = true
    for (let step = 0; step < 10 && more; step++) {
      more = await runSeedMediaPurgeStep(jobId, {
        repository: new D1SeedMediaPurgeRepository(env.DB),
        bucket: new R2BucketAdapter(MEDIA_BUCKET, 'http://localhost'),
        clock: harness.clock,
        idGenerator: SystemIdGenerator, schemaMutator: new D1SchemaMutator(env.DB),
        mediaUsageRepository: new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), new UnconfiguredPrivacyService()),
      })
    }
    expect(more).toBe(false)
  }

  describe('uniqueness of slugs', () => {
    const flag = (alias: string) => ({ alias, label: alias, type: 'boolean', policies: { filter: true } })

    it('holds for a seed with a filterable field called slug_active', async () => {
      const slug = uniqueSlug('field')
      await createSeed(slug, [title, flag('slug_active')])
      await createEntry(slug, { title: 'first', slug: 'same' })

      const duplicate = await admin.post(`/api/content/${slug}`, { title: 'second', slug: 'same' })

      expect(duplicate.status, await duplicate.clone().text()).toBe(409)
      expect(await count(`content_${slug}`)).toBe(1)
    })

    it('holds for a seed created after one whose slug adds _slug to its own', async () => {
      const slug = uniqueSlug('pair')
      await createSeed(`${slug}_slug`, [title, flag('active')])
      await createSeed(slug)
      await createEntry(slug, { title: 'first', slug: 'same' })

      const duplicate = await admin.post(`/api/content/${slug}`, { title: 'second', slug: 'same' })

      expect(duplicate.status, await duplicate.clone().text()).toBe(409)
      expect(await count(`content_${slug}`)).toBe(1)
    })

    /** What an earlier version left: no index on the slugs, and entries that share one. */
    async function createSeedWithoutSlugIndex(slug: string, entrySlugs: string[]) {
      await createSeed(slug)
      await harness.db.prepare(`DROP INDEX "uq_${slug}:slug"`).run()
      for (const [index, entrySlug] of entrySlugs.entries()) {
        await harness.db
          .prepare(`INSERT INTO content_${slug} (id, slug, status, title, created_at, updated_at) VALUES (?, ?, 'draft', 'x', 1, 1)`)
          .bind(`${slug}_${index}`, entrySlug)
          .run()
      }
    }

    it('comes back when the seed is saved', async () => {
      const slug = uniqueSlug('restored')
      await createSeedWithoutSlugIndex(slug, ['same'])

      const saved = await admin.put(`/api/seeds/${slug}`, await definitionOf(slug))

      expect(saved.status, await saved.clone().text()).toBe(200)
      const duplicate = await admin.post(`/api/content/${slug}`, { title: 'second', slug: 'same' })
      expect(duplicate.status).toBe(409)
    })

    it('stops a save that finds equal slugs, and names them', async () => {
      const slug = uniqueSlug('doubled')
      await createSeedWithoutSlugIndex(slug, ['same', 'same', 'alone'])

      const saved = await admin.put(`/api/seeds/${slug}`, { ...(await definitionOf(slug)), label: 'Changed' })

      expect(saved.status, await saved.clone().text()).toBe(422)
      const body = await saved.json<ProblemBody>()
      expect(body.type).toMatch(/unique-violates-existing-data$/)
      expect(body.detail).toContain(`'same'`)
      expect(body.detail).not.toContain(`'alone'`)
      expect((await definitionOf(slug)).label).toBe(slug)
    })
  })

  describe('a table two seeds need', () => {
    it.each([
      ['the drafts of another seed', 'drafts', [title], { allowDrafts: true }, [title]],
      ['a table of another search index', 'data', [title, notes], {}, [title, notes]],
    ])('refuses a seed named like %s', async (_name, suffix, branches, extra, otherBranches) => {
      const slug = uniqueSlug('first')
      await createSeed(slug, branches, extra)

      const response = await postSeed(`${slug}_${suffix}`, otherBranches)

      expect(await expectRefused(response)).toContain(`${slug}_${suffix}`)
      expect((await admin.get(`/api/seeds/${slug}_${suffix}`)).status).toBe(404)
    })

    it('refuses drafts for a seed when another one is stored under the name of their table', async () => {
      const slug = uniqueSlug('later')
      await createSeed(slug)
      await createSeed(`${slug}_drafts`)

      const response = await admin.put(`/api/seeds/${slug}`, { ...(await definitionOf(slug)), allowDrafts: true })

      expect(await expectRefused(response)).toContain(`content_${slug}_drafts`)
      expect(await columns(`content_${slug}_drafts`)).toContain('title')
      expect((await definitionOf(slug)).allowDrafts ?? false).toBe(false)
    })

    it('refuses a name that a deactivated seed still holds', async () => {
      const slug = uniqueSlug('inactive')
      await createSeed(slug, [title], { allowDrafts: true })
      const deactivated = await admin.delete(`/api/seeds/${slug}`)
      expect(deactivated.status).toBe(200)

      const response = await postSeed(`${slug}_drafts`, [title])

      expect(await expectRefused(response)).toContain(`content_${slug}_drafts`)
      expect(await columns(`content_${slug}_drafts`)).toContain('entry_id')
    })

    it('reports the collision in the plan, which cannot be applied', async () => {
      const slug = uniqueSlug('planned')
      await createSeed(slug, [title], { allowDrafts: true })
      await admin.delete(`/api/seeds/${slug}`)
      const other = `${slug}_drafts`
      const candidate = { slug: other, label: other, displayNameAlias: 'title', branches: [{ id: 'br_01', ...title }] }

      const response = await admin.post(`/api/seeds/${other}/mcp-plan`, { candidate })

      expect(response.status, await response.clone().text()).toBe(200)
      const plan = await response.json<{ applicable: boolean; issues: { fatal: boolean; messages: string[] }[] }>()
      expect(plan.applicable).toBe(false)
      expect(plan.issues.filter(issue => issue.fatal).flatMap(issue => issue.messages).join()).toContain(`content_${slug}_drafts`)
    })

    it('accepts a slug that ends in _drafts when no seed needs that table', async () => {
      const response = await postSeed(`${uniqueSlug('alone')}_drafts`, [title])

      expect(response.status, await response.clone().text()).toBe(201)
    })
  })

  describe('deleting one of two seeds or fields with similar names', () => {
    it('keeps the entries of p_drafts when p is purged', async () => {
      const slug = uniqueSlug('purged')
      await createSeed(slug)
      await createSeed(`${slug}_drafts`)
      await createEntry(`${slug}_drafts`, { title: 'kept' })

      await purgeSeed(slug)

      expect(await columns(`content_${slug}`)).toEqual([])
      expect(await count(`content_${slug}_drafts`)).toBe(1)
    })

    it('finds the files of p and of p_drafts, each under its own seed', async () => {
      const slug = uniqueSlug('media')
      const image = { alias: 'image', label: 'Image', type: 'file' }
      await createSeed(slug, [title, image])
      await createSeed(`${slug}_drafts`, [title, image])
      await createEntry(slug, { title: 'one', image: 'http://localhost/api/media/one.png' })
      await createEntry(`${slug}_drafts`, { title: 'two', image: 'http://localhost/api/media/two.png' })
      const repository = new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), new UnconfiguredPrivacyService())

      const usage = await repository.scan()

      expect(usage.references.get('one.png')).toMatchObject([{ seedSlug: slug }])
      expect(usage.references.get('two.png')).toMatchObject([{ seedSlug: `${slug}_drafts` }])
    })

    it('keeps the links of the relation b_drafts when b is dropped', async () => {
      const target = uniqueSlug('target')
      const slug = uniqueSlug('relations')
      const relation = (alias: string) => ({ alias, label: alias, type: 'relation', multiple: true, targetSeed: target })
      await createSeed(target)
      await createSeed(slug, [title, relation('b'), relation('b_drafts')])
      const linked = await createEntry(target, { title: 'linked' })
      await createEntry(slug, { title: 'first', b_drafts: [linked] })

      const response = await admin.delete(`/api/seeds/${slug}/branches/${await branchId(slug, 'b')}`, confirmed(`${slug}.b`))

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await columns(`rel_${slug}_b`)).toEqual([])
      expect(await count(`rel_${slug}_b_drafts`)).toBe(1)
    })

    it('keeps the field of p_drafts when p drops one with the same alias', async () => {
      const slug = uniqueSlug('column')
      await createSeed(slug, [title, notes])
      await createSeed(`${slug}_drafts`, [title, notes])

      const response = await admin.delete(`/api/seeds/${slug}/branches/${await branchId(slug, 'notes')}`, confirmed(`${slug}.notes`))

      expect(response.status, await response.clone().text()).toBe(200)
      expect(await columns(`content_${slug}`)).not.toContain('notes')
      expect(await columns(`content_${slug}_drafts`)).toContain('notes')
    })
  })

  describe('an alias the DDL cannot use', () => {
    const text = (alias: string) => ({ alias, label: alias, type: 'text', policies: { search: true } })

    // The rename route refuses a name that is always reserved as a malformed body, and a field that has it as a conflict.
    const cases: [alias: string, branches: object[], extra: Record<string, unknown>, renameStatus: number][] = [
      ['iD', [text('iD')], {}, 400],
      ['tItle', [text('tItle')], {}, 409],
      ['created_At', [text('created_At')], {}, 400],
      ['rowid', [text('rowid')], {}, 400],
      ['rank', [text('rank')], {}, 422],
      ['entry_id', [text('entry_id')], {}, 422],
      ['email_bidx', [secretEmail, { alias: 'email_bidx', label: 'Hash', type: 'number' }], {}, 422],
      ['live_snapshot_at', [{ alias: 'live_snapshot_at', label: 'Snapshot', type: 'number' }], { allowDrafts: true }, 422],
    ]

    it.each(cases)('refuses %s in a new seed and creates nothing', async (alias, branches, extra) => {
      const slug = uniqueSlug('alias')

      const response = await postSeed(slug, [title, ...branches], extra)

      expect(await expectRefused(response)).toContain(alias)
      expect(await columns(`content_${slug}`)).toEqual([])
    })

    it.each(cases)('refuses a field renamed to %s and keeps the old one', async (alias, branches, extra, status) => {
      const slug = uniqueSlug('rename')
      const plain = branches.map(branch => ('alias' in branch && branch.alias === alias ? { ...branch, alias: 'plain' } : branch))
      await createSeed(slug, [title, ...plain], extra)

      const response = await admin.patch(`/api/seeds/${slug}/branches/${await branchId(slug, 'plain')}/rename`, {
        newAlias: alias, confirm: `${slug}.plain`,
      })

      expect(response.status, await response.clone().text()).toBe(status)
      expect(await columns(`content_${slug}`)).toContain('plain')
    })
  })
})
