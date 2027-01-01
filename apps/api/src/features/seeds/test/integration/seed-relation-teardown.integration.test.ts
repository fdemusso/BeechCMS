// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Seeds slice — relation storage on deletion (real D1). Deleting a content type, or removing one of its relations,
 * must leave no foreign key that blocks writes on another type. The purge runs through the job step, as the queue does.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { SystemIdGenerator, UnconfiguredPrivacyService } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { D1SchemaMutator } from '../../../../shared/db/migrations/schema-mutator.d1'
import { D1MediaUsageRepository } from '../../../../shared/db/repositories/d1-media-usage.repository'
import { D1SeedRepository } from '../../../../shared/db/repositories/seed.repository.d1'
import { D1SeedMediaPurgeRepository } from '../../../../shared/db/repositories/seed-media-purge.repository.d1'
import { R2BucketAdapter } from '../../../../shared/storage/r2-bucket'
import { runSeedMediaPurgeStep } from '../../seed-media-purge'

interface BranchBody { id: string; alias: string }
interface SeedRecordBody {
  definition: { branches: BranchBody[] } & Record<string, unknown>
}

const mediaBucket = () =>
  new R2BucketAdapter((env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET, 'http://localhost')

describe('seeds slice — relation storage teardown (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      // A purge appends to the deletion ledger in the bucket.
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, bucket: mediaBucket() }),
    })
    admin = await harness.asUser('admin')
  })

  const titleBranch = { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true }

  function relation(alias: string, targetSeed: string, multiple: boolean, onDelete = 'RESTRICT') {
    return { alias, label: alias, type: 'relation', targetSeed, multiple, onDelete }
  }

  async function createSeed(slug: string, ...relations: Array<Record<string, unknown>>) {
    const response = await admin.post('/api/seeds', { slug, label: slug, branches: [titleBranch, ...relations] })
    expect(response.status, await response.clone().text()).toBe(201)
  }

  async function createEntry(slug: string, data: Record<string, unknown> = {}) {
    const name = `entry-${SystemIdGenerator.uuid()}`
    const response = await admin.post(`/api/content/${slug}`, { title: name, slug: name, ...data })
    expect(response.status, await response.clone().text()).toBe(201)
    return (await response.json<{ id: string }>()).id
  }

  /** Trashes the entry and deletes it for good: only the second step reaches the foreign keys. */
  async function purgeEntry(slug: string, id: string) {
    const trashed = await admin.delete(`/api/content/${slug}/${id}`)
    expect(trashed.status, await trashed.clone().text()).toBe(200)
    await admin.post(`/api/content/${slug}/trash/bulk-purge`, { ids: [id] })
    const row = await harness.db.prepare(`SELECT COUNT(*) AS n FROM content_${slug} WHERE id = ?`).bind(id).first<{ n: number }>()
    return row?.n === 0
  }

  async function hardDelete(slug: string) {
    const response = await admin.delete(`/api/seeds/${slug}/hard`, {
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: slug }),
    })
    expect(response.status, await response.clone().text()).toBe(202)
    const { jobId } = await response.json<{ jobId: string }>()
    const repository = new D1SeedMediaPurgeRepository(env.DB)
    const bucket = mediaBucket()
    let more = true
    for (let step = 0; step < 10 && more; step++) {
      more = await runSeedMediaPurgeStep(jobId, {
        repository, bucket, clock: harness.clock, idGenerator: SystemIdGenerator, schemaMutator: new D1SchemaMutator(env.DB),
        mediaUsageRepository: new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), new UnconfiguredPrivacyService()),
      })
    }
    return (await repository.get(jobId))?.phase
  }

  async function record(slug: string) {
    return (await (await admin.get(`/api/seeds/${slug}`)).json<SeedRecordBody>()).definition
  }

  async function putWithout(slug: string, alias: string) {
    const definition = await record(slug)
    return admin.put(`/api/seeds/${slug}`, { ...definition, branches: definition.branches.filter(b => b.alias !== alias) })
  }

  /** What an earlier version did on such a PUT: the definition forgets the relation, its storage stays. */
  async function forgetBranch(slug: string, alias: string) {
    const definition = await record(slug)
    const repository = new D1SeedRepository(env.DB)
    await repository.upsert(slug, { ...definition, branches: definition.branches.filter(b => b.alias !== alias) } as never, 'runtime')
    await repository.bumpRegistryVersion()
    __resetSeedRegistryCache()
  }

  async function orphans(slug: string) {
    return (await (await admin.get(`/api/seeds/${slug}/orphans`)).json<{ orphans: string[] }>()).orphans
  }

  async function tables() {
    const rows = await harness.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>()
    return rows.results.map(row => row.name)
  }

  it('hard-deletes a type whose RESTRICT relation to itself links its entries', async () => {
    await createSeed('td_self')
    const added = await admin.post('/api/seeds/td_self/branches', relation('parent', 'td_self', false))
    expect(added.status).toBe(200)
    const root = await createEntry('td_self')
    await createEntry('td_self', { parent: root })

    const phase = await hardDelete('td_self')

    expect(phase).toBe('done')
    expect(await tables()).not.toContain('content_td_self')
  })

  it('refuses to hard-delete a type another type relates to', async () => {
    await createSeed('td_kept_target')
    await createSeed('td_kept_source', relation('target', 'td_kept_target', false))

    const response = await admin.delete('/api/seeds/td_kept_target/hard', {
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'td_kept_target' }),
    })

    expect(response.status).toBe(409)
    expect(await tables()).toContain('content_td_kept_target')
  })

  it('rejects a PUT that leaves a relation out and keeps its storage', async () => {
    await createSeed('td_put_target')
    await createSeed('td_put', relation('one', 'td_put_target', false), relation('many', 'td_put_target', true))

    const withoutOne = await putWithout('td_put', 'one')
    const withoutMany = await putWithout('td_put', 'many')

    expect([withoutOne.status, withoutMany.status]).toEqual([422, 422])
    expect((await record('td_put')).branches.map(b => b.alias)).toEqual(['title', 'one', 'many'])
    expect(await tables()).toContain('rel_td_put_many')
  })

  it('lists the junction of a forgotten relation as an orphan and drops it, freeing the target entry', async () => {
    await createSeed('td_old_target')
    await createSeed('td_old', relation('many', 'td_old_target', true))
    const target = await createEntry('td_old_target')
    await createEntry('td_old', { many: [target] })
    await forgetBranch('td_old', 'many')
    expect(await orphans('td_old')).toEqual(['many'])

    const response = await admin.delete('/api/seeds/td_old/orphans/many', {
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'td_old.many' }),
    })

    expect(response.status, await response.clone().text()).toBe(200)
    expect(await tables()).not.toContain('rel_td_old_many')
    expect(await purgeEntry('td_old_target', target)).toBe(true)
  })

  it('hard-deletes a type that forgotten RESTRICT relations still link to, and leaves their owner writable', async () => {
    await createSeed('td_gone_target')
    await createSeed('td_owner', relation('one', 'td_gone_target', false), relation('many', 'td_gone_target', true))
    const target = await createEntry('td_gone_target')
    const owner = await createEntry('td_owner', { one: target, many: [target] })
    await forgetBranch('td_owner', 'one')
    await forgetBranch('td_owner', 'many')

    const phase = await hardDelete('td_gone_target')

    expect(phase).toBe('done')
    expect(await tables()).not.toContain('rel_td_owner_many')
    expect(await orphans('td_owner')).toEqual([])
    expect(await purgeEntry('td_owner', owner)).toBe(true)
    await createEntry('td_owner')
  })

  it('removes storage an earlier deletion left pointing at a missing type', async () => {
    await createSeed('td_dead_target')
    await createSeed('td_dead_parent', relation('many', 'td_dead_target', true, 'CASCADE'))
    await createSeed('td_dead_ref', relation('one', 'td_dead_target', false, 'SET NULL'))
    await createSeed('td_dead_owner', relation('links', 'td_dead_target', true, 'CASCADE'))
    const survivor = await createEntry('td_dead_ref')
    await forgetBranch('td_dead_ref', 'one')
    await forgetBranch('td_dead_owner', 'links')
    await forgetBranch('td_dead_parent', 'many')
    // The tables of an earlier hard delete: the target is gone, the keys pointing at it are not.
    await harness.db.batch([
      harness.db.prepare('DROP TABLE content_td_dead_target'),
      harness.db.prepare("DELETE FROM seeds WHERE slug = 'td_dead_target'"),
      harness.db.prepare("UPDATE seed_meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE id = 'registry_version'"),
    ])
    __resetSeedRegistryCache()

    const purged = await purgeEntry('td_dead_ref', survivor)

    expect(purged).toBe(true)
    const remaining = await tables()
    expect(remaining).not.toContain('rel_td_dead_owner_links')
    expect(remaining).not.toContain('rel_td_dead_parent_many')
    await createEntry('td_dead_owner')
  })
})
