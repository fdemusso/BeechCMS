// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Seed hard deletion through HTTP and its durable background continuation against real D1 and R2. */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, generateSeedPurgeGuards, SystemIdGenerator, UnconfiguredPrivacyService } from '@beechcms/core'
import { CANONICAL_SEEDS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { D1MediaUsageRepository } from '../../../../shared/db/repositories/d1-media-usage.repository'
import { D1SeedRepository } from '../../../../shared/db/repositories/seed.repository.d1'
import { D1SchemaMutator } from '../../../../shared/db/migrations/schema-mutator.d1'
import { D1SeedMediaPurgeRepository } from '../../../../shared/db/repositories/seed-media-purge.repository.d1'
import { R2BucketAdapter } from '../../../../shared/storage/r2-bucket'
import { runSeedMediaPurgeStep } from '../../seed-media-purge'

// The canonical posts seed has an inbound self-relation, which deliberately blocks hard deletion.
const mediaSeed = defineSeed({
  slug: 'purge_articles', label: 'Purge Article', displayNameAlias: 'title', allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'image', label: 'Image', type: 'file' },
    { id: 'br_03', alias: 'body', label: 'Body', type: 'richtext' },
  ],
})

// Holds a file of the purged seed from outside it; the other tests never touch this seed.
const keeperSeed = defineSeed({
  slug: 'purge_keeper', label: 'Purge Keeper', displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'image', label: 'Image', type: 'file' },
  ],
})

describe('seeds slice — media purge (real D1 and R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  let bucket: R2BucketAdapter
  let repository: D1SeedMediaPurgeRepository

  beforeEach(async () => {
    await env.DB.prepare('DROP TABLE IF EXISTS purge_blocker').run()
    // D1 persists for the file; a pending job's guards must be removed before harness reset.
    for (const sql of generateSeedPurgeGuards(mediaSeed).drop) await env.DB.prepare(sql).run()
    await env.DB.prepare('DELETE FROM seed_media_purge_jobs').run()
    await env.DB.prepare("DELETE FROM media_objects WHERE key IN ('live.png', 'draft.png', 'richtext.png')").run()
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB, seeds: [mediaSeed, keeperSeed, ...CANONICAL_SEEDS],
      env: { MEDIA_BUCKET: (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET },
      createApp: authProviders => createBeechApp({ seeds: [], authProviders }),
    })
    // The harness provisions definitions as manifest-owned; this route requires a runtime seed.
    await env.DB.prepare("UPDATE seeds SET source = 'runtime' WHERE slug IN ('purge_articles', 'purge_keeper')").run()
    admin = await harness.asUser('admin')
    bucket = new R2BucketAdapter((env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET, 'http://localhost')
    repository = new D1SeedMediaPurgeRepository(env.DB)
  })

  async function arrangeMedia(): Promise<string> {
    await env.MEDIA_BUCKET.put('live.png', 'live')
    await env.MEDIA_BUCKET.put('draft.png', 'draft')
    await env.DB.prepare(`INSERT INTO media_objects (key, filename, mime_type, size_bytes)
      VALUES ('live.png', 'live.png', 'image/png', 4), ('draft.png', 'draft.png', 'image/png', 5)`).run()
    const created = await admin.post('/api/content/purge_articles', {
      title: 'Article', slug: 'article', image: 'http://localhost/api/media/live.png',
    })
    if (created.status !== 201) throw new Error(`content create returned ${created.status}: ${await created.text()}`)
    const { id } = await created.json<{ id: string }>()
    const draft = await admin.put(`/api/content/purge_articles/${id}/draft`, { image: 'http://localhost/api/media/draft.png' })
    if (draft.status !== 200) throw new Error(`draft save returned ${draft.status}: ${await draft.text()}`)
    return id
  }

  async function drainPurge(jobId: string): Promise<boolean> {
    let more = true
    for (let step = 0; step < 10 && more; step++) {
      more = await runSeedMediaPurgeStep(jobId, {
        repository, bucket, clock: harness.clock, idGenerator: SystemIdGenerator, schemaMutator: new D1SchemaMutator(env.DB),
        mediaUsageRepository: new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), new UnconfiguredPrivacyService()),
      })
    }
    return more
  }

  it('accepts hard deletion with 202 while keeping both tables and media until staging finishes', async () => {
    await arrangeMedia()

    const response = await admin.delete('/api/seeds/purge_articles/hard', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'purge_articles' }),
    })

    if (response.status !== 202) throw new Error(`seed purge returned ${response.status}: ${await response.text()}`)
    expect(response.status).toBe(202)
    const body = await response.json<{ jobId: string; status: string }>()
    expect(body.status).toBe('pending')
    expect(response.headers.get('Location')).toBe(`/api/seeds/purges/${body.jobId}`)

    const stored = await repository.get(body.jobId)
    expect(stored?.phase).toBe('live')
    const seed = await env.DB.prepare('SELECT status FROM seeds WHERE slug = ?').bind('purge_articles')
      .first<{ status: string }>()
    expect(seed?.status).toBe('deleted')
    expect(await env.MEDIA_BUCKET.get('live.png')).not.toBeNull()
    expect(await env.MEDIA_BUCKET.get('draft.png')).not.toBeNull()
  })

  it('stages live and draft keys before DROP, then purges both through bounded background steps', async () => {
    await arrangeMedia()
    const accepted = await admin.delete('/api/seeds/purge_articles/hard', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'purge_articles' }),
    })
    if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}: ${await accepted.text()}`)
    const { jobId } = await accepted.json<{ jobId: string }>()

    const more = await drainPurge(jobId)

    expect(more).toBe(false)
    const job = await repository.get(jobId)
    expect(job?.phase).toBe('done')
    expect(job?.stagedCount).toBe(2)
    expect(job?.purgedCount).toBe(2)
    const table = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sqlite_master
      WHERE name IN ('content_purge_articles', 'content_purge_articles_drafts')`).first<{ n: number }>()
    expect(table?.n).toBe(0)
    expect(await env.MEDIA_BUCKET.get('live.png')).toBeNull()
    expect(await env.MEDIA_BUCKET.get('draft.png')).toBeNull()
    const media = await env.DB.prepare(`SELECT COUNT(*) AS n FROM media_objects
      WHERE key IN ('live.png', 'draft.png')`).first<{ n: number }>()
    expect(media?.n).toBe(0)
  })

  it('purges the files of 60 entries read in one page, more than D1 can bind two parameters each', async () => {
    const keys = Array.from({ length: 60 }, (_, index) => `many-${index}.png`)
    await Promise.all(keys.map(key => env.MEDIA_BUCKET.put(key, key)))
    const insert = env.DB.prepare(`INSERT INTO content_purge_articles (id, slug, status, title, image) VALUES (?, ?, 'published', 'Many', ?)`)
    await env.DB.batch(keys.map(key => insert.bind(crypto.randomUUID(), key, `http://localhost/api/media/${key}`)))
    const accepted = await admin.delete('/api/seeds/purge_articles/hard', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'purge_articles' }),
    })
    if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}: ${await accepted.text()}`)
    const { jobId } = await accepted.json<{ jobId: string }>()

    const more = await drainPurge(jobId)

    expect(more).toBe(false)
    expect((await repository.get(jobId))?.purgedCount).toBe(keys.length)
    expect((await env.MEDIA_BUCKET.list({ prefix: 'many-' })).objects).toEqual([])
  })

  it('removes the seed layout and views with the seed while keeping other seeds\' rows', async () => {
    await arrangeMedia()
    await env.DB.prepare('DELETE FROM seed_layouts').run()
    await env.DB.prepare('DELETE FROM seed_views').run()
    await env.DB.prepare(`INSERT INTO seed_layouts (slug, layout, updated_at, updated_by)
      VALUES ('purge_articles', '{}', 0, 'admin'), ('other_seed', '{}', 0, 'admin')`).run()
    await env.DB.prepare(`INSERT INTO seed_views (id, seed_slug, view_type, position, config, updated_by)
      VALUES ('v1', 'purge_articles', 'table', 0, '{}', 'admin'), ('v2', 'other_seed', 'table', 0, '{}', 'admin')`).run()
    const accepted = await admin.delete('/api/seeds/purge_articles/hard', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'purge_articles' }),
    })
    if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}: ${await accepted.text()}`)
    const { jobId } = await accepted.json<{ jobId: string }>()

    await drainPurge(jobId)

    const layouts = await env.DB.prepare('SELECT slug FROM seed_layouts').all<{ slug: string }>()
    expect(layouts.results.map(row => row.slug)).toEqual(['other_seed'])
    const views = await env.DB.prepare('SELECT seed_slug FROM seed_views').all<{ seed_slug: string }>()
    expect(views.results.map(row => row.seed_slug)).toEqual(['other_seed'])
  })

  it("dropping a seed deletes its entry templates and keeps another seed's templates", async () => {
    await arrangeMedia()
    for (const slug of ['purge_articles', 'posts']) {
      const created = await admin.post(`/api/content/${slug}/entry-templates`, { name: 'Weekly', values: { title: 'Digest' } })
      if (created.status !== 201) throw new Error(`entry template create returned ${created.status}: ${await created.text()}`)
    }
    const accepted = await admin.delete('/api/seeds/purge_articles/hard', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'purge_articles' }),
    })
    if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}: ${await accepted.text()}`)
    const { jobId } = await accepted.json<{ jobId: string }>()

    await drainPurge(jobId)

    const templates = await env.DB.prepare('SELECT seed_slug FROM entry_templates').all<{ seed_slug: string }>()
    expect(templates.results.map(row => row.seed_slug)).toEqual(['posts'])
  })

  async function purgeArticlesSeed(): Promise<string> {
    const accepted = await admin.delete('/api/seeds/purge_articles/hard', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'purge_articles' }),
    })
    if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}: ${await accepted.text()}`)
    const { jobId } = await accepted.json<{ jobId: string }>()
    return jobId
  }

  async function createTemplate(slug: string, image: string): Promise<void> {
    const created = await admin.post(`/api/content/${slug}/entry-templates`, { name: 'Cover', values: { image } })
    if (created.status !== 201) throw new Error(`entry template create returned ${created.status}: ${await created.text()}`)
  }

  it("keeps a staged file that another seed's entry template references and counts only deleted files", async () => {
    await arrangeMedia()
    await createTemplate('posts', 'http://localhost/api/media/live.png')
    const jobId = await purgeArticlesSeed()

    const more = await drainPurge(jobId)

    expect(more).toBe(false)
    const job = await repository.get(jobId)
    expect(job?.phase).toBe('done')
    expect(job?.stagedCount).toBe(1)
    expect(job?.purgedCount).toBe(1)
    expect(await env.MEDIA_BUCKET.get('live.png')).not.toBeNull()
    expect(await env.MEDIA_BUCKET.get('draft.png')).toBeNull()
    const tracked = await env.DB.prepare("SELECT key FROM media_objects WHERE key IN ('live.png', 'draft.png')")
      .all<{ key: string }>()
    expect(tracked.results.map(row => row.key)).toEqual(['live.png'])
  })

  it("deletes a file referenced by the purged seed's own entry template along with the seed", async () => {
    await arrangeMedia()
    await createTemplate('purge_articles', 'http://localhost/api/media/live.png')
    const jobId = await purgeArticlesSeed()

    const more = await drainPurge(jobId)

    expect(more).toBe(false)
    const job = await repository.get(jobId)
    expect(job?.phase).toBe('done')
    expect(job?.stagedCount).toBe(2)
    expect(job?.purgedCount).toBe(2)
    expect(await env.MEDIA_BUCKET.get('live.png')).toBeNull()
    expect(await env.MEDIA_BUCKET.get('draft.png')).toBeNull()
  })

  it('keeps a staged file that a post of another seed references', async () => {
    // The seed purge only checked entry templates, so a file shared with another seed's entry was deleted.
    await arrangeMedia()
    const keeper = await admin.post('/api/content/posts', { title: 'Keeper', image: 'http://localhost/api/media/live.png' })
    if (keeper.status !== 201) throw new Error(`keeper create returned ${keeper.status}: ${await keeper.text()}`)
    const jobId = await purgeArticlesSeed()

    const more = await drainPurge(jobId)

    expect(more).toBe(false)
    const job = await repository.get(jobId)
    expect(job?.phase).toBe('done')
    expect(job?.purgedCount).toBe(1)
    expect(await env.MEDIA_BUCKET.get('live.png')).not.toBeNull()
    expect(await env.MEDIA_BUCKET.get('draft.png')).toBeNull()
    const tracked = await env.DB.prepare("SELECT key FROM media_objects WHERE key IN ('live.png', 'draft.png')")
      .all<{ key: string }>()
    expect(tracked.results.map(row => row.key)).toEqual(['live.png'])
  })

  it('keeps a staged file that an entry of a soft-deleted seed references', async () => {
    // The old scan listed active seeds only, so entries of a soft-deleted seed (still restorable) did not protect their files.
    await arrangeMedia()
    const keeper = await admin.post('/api/content/purge_keeper', { title: 'Keeper', image: 'http://localhost/api/media/live.png' })
    if (keeper.status !== 201) throw new Error(`keeper create returned ${keeper.status}: ${await keeper.text()}`)
    const softDeleted = await admin.delete('/api/seeds/purge_keeper')
    if (softDeleted.status !== 200) throw new Error(`soft delete returned ${softDeleted.status}: ${await softDeleted.text()}`)
    const jobId = await purgeArticlesSeed()

    const more = await drainPurge(jobId)

    expect(more).toBe(false)
    const job = await repository.get(jobId)
    expect(job?.phase).toBe('done')
    expect(job?.purgedCount).toBe(1)
    expect(await env.MEDIA_BUCKET.get('live.png')).not.toBeNull()
    expect(await env.MEDIA_BUCKET.get('draft.png')).toBeNull()
    const tracked = await env.DB.prepare("SELECT key FROM media_objects WHERE key IN ('live.png', 'draft.png')")
      .all<{ key: string }>()
    expect(tracked.results.map(row => row.key)).toEqual(['live.png'])
  })

  it("stages and deletes a file embedded only in the purged seed's rich text", async () => {
    // Rich text was not a staging candidate, so a file embedded only in the purged seed's bodies leaked to the bucket.
    await arrangeMedia()
    await env.MEDIA_BUCKET.put('richtext.png', 'embedded')
    await env.DB.prepare("INSERT INTO media_objects (key, filename, mime_type, size_bytes) VALUES ('richtext.png', 'richtext.png', 'image/png', 8)").run()
    const embedded = await admin.post('/api/content/purge_articles', {
      title: 'Embedded', slug: 'embedded',
      body: '<p><img src="http://localhost/api/media/richtext.png"></p>',
    })
    if (embedded.status !== 201) throw new Error(`embedded create returned ${embedded.status}: ${await embedded.text()}`)
    const jobId = await purgeArticlesSeed()

    const more = await drainPurge(jobId)

    expect(more).toBe(false)
    const job = await repository.get(jobId)
    expect(job?.phase).toBe('done')
    expect(job?.stagedCount).toBe(3)
    expect(job?.purgedCount).toBe(3)
    expect(await env.MEDIA_BUCKET.get('richtext.png')).toBeNull()
    const tracked = await env.DB.prepare("SELECT COUNT(*) AS n FROM media_objects WHERE key = 'richtext.png'").first<{ n: number }>()
    expect(tracked?.n).toBe(0)
  })

  it('persists a row cursor after one page while later rows and media remain intact', async () => {
    await arrangeMedia()
    for (let index = 0; index < 100; index++) {
      const created = await admin.post('/api/content/purge_articles', {
        title: `Extra ${index}`, slug: `extra-${index}`,
      })
      if (created.status !== 201) throw new Error(`extra content create returned ${created.status}`)
    }
    const accepted = await admin.delete('/api/seeds/purge_articles/hard', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'purge_articles' }),
    })
    if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}`)
    const { jobId } = await accepted.json<{ jobId: string }>()

    const more = await runSeedMediaPurgeStep(jobId, { repository, bucket, clock: harness.clock,
      idGenerator: SystemIdGenerator, schemaMutator: new D1SchemaMutator(env.DB),
      mediaUsageRepository: new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), new UnconfiguredPrivacyService()) })

    expect(more).toBe(true)
    const job = await repository.get(jobId)
    expect(job?.phase).toBe('live')
    expect(job?.cursor).toBeGreaterThan(0)
    expect(job?.stagedCount).toBe(1)
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM content_purge_articles').first<{ n: number }>()
    expect(rows?.n).toBe(101)
    expect(await env.MEDIA_BUCKET.get('live.png')).not.toBeNull()
  })

  it('restores the seed and preserves media when the atomic table drop fails', async () => {
    const entryId = await arrangeMedia()
    // A real FK blocker makes the generated DROP batch fail after draft-table statements begin.
    await env.DB.prepare(`CREATE TABLE purge_blocker (
      id TEXT PRIMARY KEY, article_id TEXT NOT NULL REFERENCES content_purge_articles(id))`).run()
    await env.DB.prepare('INSERT INTO purge_blocker (id, article_id) VALUES (?, ?)')
      .bind('block', entryId).run()
    const accepted = await admin.delete('/api/seeds/purge_articles/hard', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'purge_articles' }),
    })
    if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}: ${await accepted.text()}`)
    const { jobId } = await accepted.json<{ jobId: string }>()

    const result = await drainPurge(jobId)

    expect(result).toBe(false)
    expect((await repository.get(jobId))?.phase).toBe('failed')
    const seed = await env.DB.prepare('SELECT status FROM seeds WHERE slug = ?').bind('purge_articles')
      .first<{ status: string }>()
    expect(seed?.status).toBe('active')
    const tables = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sqlite_master
      WHERE name IN ('content_purge_articles', 'content_purge_articles_drafts')`).first<{ n: number }>()
    expect(tables?.n).toBe(2)
    expect(await env.MEDIA_BUCKET.get('live.png')).not.toBeNull()
    expect(await env.MEDIA_BUCKET.get('draft.png')).not.toBeNull()
  })

  describe('soft-deleted seed', () => {
    async function softDeleteSeed(): Promise<void> {
      const response = await admin.delete('/api/seeds/purge_articles')
      if (response.status !== 200) throw new Error(`soft delete returned ${response.status}: ${await response.text()}`)
    }

    function requestHardDelete(slug: string): Promise<Response> {
      return admin.delete(`/api/seeds/${slug}/hard`, {
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: slug }),
      })
    }

    it('accepts hard deletion with 202 and keeps the seed soft-deleted while staging runs', async () => {
      await arrangeMedia()
      await softDeleteSeed()

      const response = await requestHardDelete('purge_articles')

      expect(response.status).toBe(202)
      const { jobId } = await response.json<{ jobId: string }>()
      expect((await repository.get(jobId))?.phase).toBe('live')
      const seed = await env.DB.prepare('SELECT status FROM seeds WHERE slug = ?').bind('purge_articles')
        .first<{ status: string }>()
      expect(seed?.status).toBe('deleted')
      expect(await env.MEDIA_BUCKET.get('live.png')).not.toBeNull()
    })

    it('purges tables, seed row and media once the background steps drain', async () => {
      await arrangeMedia()
      await softDeleteSeed()
      const accepted = await requestHardDelete('purge_articles')
      if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}: ${await accepted.text()}`)
      const { jobId } = await accepted.json<{ jobId: string }>()

      const more = await drainPurge(jobId)

      expect(more).toBe(false)
      expect((await repository.get(jobId))?.phase).toBe('done')
      const seed = await env.DB.prepare('SELECT COUNT(*) AS n FROM seeds WHERE slug = ?').bind('purge_articles')
        .first<{ n: number }>()
      expect(seed?.n).toBe(0)
      const tables = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sqlite_master
        WHERE name IN ('content_purge_articles', 'content_purge_articles_drafts')`).first<{ n: number }>()
      expect(tables?.n).toBe(0)
      expect(await env.MEDIA_BUCKET.get('live.png')).toBeNull()
    })

    it('leaves the seed soft-deleted, not active, when the atomic table drop fails', async () => {
      const entryId = await arrangeMedia()
      await softDeleteSeed()
      // Regression guard: rollback used to write the literal 'active', silently reviving a seed the user deleted.
      await env.DB.prepare(`CREATE TABLE purge_blocker (
        id TEXT PRIMARY KEY, article_id TEXT NOT NULL REFERENCES content_purge_articles(id))`).run()
      await env.DB.prepare('INSERT INTO purge_blocker (id, article_id) VALUES (?, ?)')
        .bind('block', entryId).run()
      const accepted = await requestHardDelete('purge_articles')
      if (accepted.status !== 202) throw new Error(`seed purge returned ${accepted.status}: ${await accepted.text()}`)
      const { jobId } = await accepted.json<{ jobId: string }>()

      const result = await drainPurge(jobId)

      expect(result).toBe(false)
      expect((await repository.get(jobId))?.phase).toBe('failed')
      const seed = await env.DB.prepare('SELECT status FROM seeds WHERE slug = ?').bind('purge_articles')
        .first<{ status: string }>()
      expect(seed?.status).toBe('deleted')
      const tables = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sqlite_master
        WHERE name IN ('content_purge_articles', 'content_purge_articles_drafts')`).first<{ n: number }>()
      expect(tables?.n).toBe(2)
      expect(await env.MEDIA_BUCKET.get('live.png')).not.toBeNull()
    })

    it('answers 404 seed-not-found for a slug that was never a seed and creates no job', async () => {
      const response = await requestHardDelete('never_existed')

      expect(response.status).toBe(404)
      const body = await response.json<{ type: string }>()
      expect(body.type).toMatch(/seed-not-found$/)
      const jobs = await env.DB.prepare('SELECT COUNT(*) AS n FROM seed_media_purge_jobs').first<{ n: number }>()
      expect(jobs?.n).toBe(0)
    })
  })
})
