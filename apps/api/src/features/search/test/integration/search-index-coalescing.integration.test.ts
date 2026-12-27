// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Search slice — coalescing of R2 index compiles, integration tier (real D1 + R2). Jobs run from the
 * queue consumer, so they are driven directly with a hand-built JobContext.
 *
 * Besides `IClock`, two external transports are stubbed because neither has a deterministic local
 * form: the queue (Miniflare delivers on wall-clock timers, so a recording `IQueueService` lets the
 * test decide when a message arrives) and the Workers AI binding (no local simulator). The R2
 * wrappers only delegate, observe, hold or reject a call.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { createExecutionContext, createScheduledController, env, waitOnExecutionContext } from 'cloudflare:test'
import { defineSeed, generateVectorTable, SystemIdGenerator, vectorTableName } from '@beechcms/core'
import type { BeechBucket, EnqueueOptions, IQueueService, JobContext } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import worker from '../../../../index'
import { createBeechApp } from '../../../../factory'
import { D1ContentRepository } from '../../../../shared/db/repositories/content.repository.d1'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import type { Env } from '../../../../types'
import {
  computeVectorJob,
  deleteVectorJob,
  drainSearchIndex,
  manifestKey,
  updateR2ManifestJob,
  vectorsKey,
  type UpdateR2ManifestPayload,
} from '../../jobs/semantic-search.worker'

const articleSeed = defineSeed({
  slug: 'coa_articles', label: 'Articles', displayNameAlias: 'title', allowPublicRead: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { search: true, public: true } },
  ],
})

const EMBEDDING_SIZE = 384
const PAST_LEASE_MS = 121_000

interface SentMessage {
  name: string
  payload: UpdateR2ManifestPayload
  options?: EnqueueOptions
}

function recordingQueue() {
  const sent: SentMessage[] = []
  const state = { accepting: true }
  const queue: IQueueService = {
    async enqueue<T>(name: string, payload: T, options?: EnqueueOptions): Promise<boolean> {
      if (!state.accepting) return false
      sent.push({ name, payload: payload as UpdateR2ManifestPayload, options })
      return true
    },
  }
  return { queue, sent, state }
}

const aiStub = {
  run: async () => ({ shape: [1, EMBEDDING_SIZE], data: [new Array<number>(EMBEDDING_SIZE).fill(0.1)] }),
}

/** Forwards every call to `target`, binding native methods so workerd accepts the proxy. */
function delegate<T extends object>(target: T, overrides: Partial<Record<keyof T, unknown>>): T {
  return new Proxy(target, {
    get(object, property) {
      if (Object.hasOwn(overrides, property)) return overrides[property as keyof T]
      const value = Reflect.get(object, property) as unknown
      return typeof value === 'function' ? value.bind(object) : value
    },
  })
}

/** Counts `vectors.bin` / `manifest.json` writes; can hold or reject the next manifest write. */
function observedBucket(bucket: R2Bucket) {
  const writes = { manifest: 0, total: 0 }
  let failNext = false
  let held: { reached: () => void; released: Promise<void> } | null = null
  const put: R2Bucket['put'] = async (key, value, options) => {
    if (failNext) {
      failNext = false
      throw new Error('R2 unavailable')
    }
    if (held && key === vectorsKey(articleSeed.slug)) {
      const hold = held
      held = null
      hold.reached()
      await hold.released
    }
    const written = await bucket.put(key, value, options)
    writes.total += 1
    if (key === manifestKey(articleSeed.slug)) writes.manifest += 1
    return written
  }
  return {
    bucket: delegate(bucket, { put }),
    writes,
    failNextPut: () => { failNext = true },
    holdNextVectorsPut() {
      let release!: () => void
      let reached!: () => void
      const released = new Promise<void>((resolve) => { release = resolve })
      const firstPutReached = new Promise<void>((resolve) => { reached = resolve })
      held = { reached, released }
      return { firstPutReached, release }
    },
  }
}

describe('search index coalescing — integration (real D1 + R2)', () => {
  let harness: TestHarness
  let admin: TestClient
  let transport: ReturnType<typeof recordingQueue>
  let r2: ReturnType<typeof observedBucket>
  let context: JobContext

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [articleSeed],
      // A permanent delete records the entry in the deletion ledger, which lives in the media bucket.
      env: { SEARCH_R2: env.SEARCH_R2, MEDIA_BUCKET: (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await env.DB.exec(generateVectorTable(articleSeed)!.replace(/\s*\n\s*/g, ' '))
    await env.DB.prepare(`DELETE FROM ${vectorTableName(articleSeed)}`).run()
    await env.DB.prepare('DELETE FROM search_index_state').run()
    await env.SEARCH_R2.delete([manifestKey(articleSeed.slug), vectorsKey(articleSeed.slug)])

    transport = recordingQueue()
    r2 = observedBucket(env.SEARCH_R2)
    context = {
      repository: new D1ContentRepository(env.DB),
      bucket: {} as BeechBucket,
      clock: harness.clock,
      idGenerator: SystemIdGenerator,
      queue: transport.queue,
      env: { DB: env.DB, AI: aiStub, SEARCH_R2: r2.bucket } as unknown as Record<string, string | undefined>,
    }
  })

  async function publish(title: string): Promise<string> {
    const created = await admin.post(`/api/content/${articleSeed.slug}`, { title, status: 'published' })
    expect(created.status).toBe(201) // precondition
    return (await created.json<{ id: string }>()).id
  }

  /** Publishes an entry and runs the vector job its publication enqueues. */
  async function index(title: string): Promise<string> {
    const id = await publish(title)
    await computeVectorJob({ seedSlug: articleSeed.slug, entryId: id }, context)
    return id
  }

  /** Delivers every recorded message once, including the ones a delivery sends. */
  async function deliverFrom(first = 0): Promise<void> {
    for (let next = first; next < transport.sent.length; next++) {
      await updateR2ManifestJob(transport.sent[next]!.payload, context)
    }
  }

  const drain = (queue: IQueueService | null = transport.queue) =>
    drainSearchIndex({ DB: env.DB, SEARCH_R2: r2.bucket } as unknown as Env, queue, harness.clock)

  async function compiledIds(): Promise<string[]> {
    const manifest = await env.SEARCH_R2.get(manifestKey(articleSeed.slug))
    if (!manifest) return []
    return (await manifest.json<{ records: { id: string }[] }>()).records.map((record) => record.id).sort()
  }

  const stateRow = () =>
    env.DB.prepare('SELECT dirty_generation, compiled_generation, claim_expires_at FROM search_index_state WHERE seed_slug = ?')
      .bind(articleSeed.slug)
      .first<{ dirty_generation: number; compiled_generation: number; claim_expires_at: number }>()

  describe('one window', () => {
    it.each([3, 12])('%i entries indexed in one window write the manifest once', async (entries) => {
      for (let n = 0; n < entries; n++) await index(`Entry ${n}`)

      await deliverFrom()

      expect(r2.writes.manifest).toBe(1)
      expect(transport.sent).toHaveLength(1)
      expect(transport.sent[0]).toMatchObject({ name: 'update_r2_manifest', options: { delaySeconds: 15 } })
    })

    it('the single compile holds every entry and leaves the state clean', async () => {
      const ids = [await index('One'), await index('Two'), await index('Three')]

      await deliverFrom()

      expect(await compiledIds()).toEqual([...ids].sort())
      expect(await stateRow()).toEqual({ dirty_generation: 3, compiled_generation: 3, claim_expires_at: 0 })
    })
  })

  describe('removals', () => {
    it('an unpublished entry leaves the index after the window compile', async () => {
      const kept = await index('Kept')
      const removed = await index('Removed')
      await deliverFrom()
      const unpublished = await admin.put(`/api/content/${articleSeed.slug}/${removed}`, { title: 'Removed', status: 'draft' })
      expect(unpublished.status).toBe(200) // precondition

      await deleteVectorJob({ seedSlug: articleSeed.slug, entryId: removed }, context)
      await deliverFrom(1)

      expect(await compiledIds()).toEqual([kept])
    })

    it('a permanently deleted entry, whose vector already cascaded, leaves the index', async () => {
      const kept = await index('Kept')
      const removed = await index('Removed')
      await deliverFrom()
      const trashed = await admin.delete(`/api/content/${articleSeed.slug}/${removed}`)
      expect(trashed.status).toBe(200) // precondition
      const purged = await admin.delete(`/api/content/${articleSeed.slug}/${removed}?purge=true`)
      expect(purged.status).toBe(200) // precondition

      await deleteVectorJob({ seedSlug: articleSeed.slug, entryId: removed }, context)
      await deliverFrom(1)

      expect(await compiledIds()).toEqual([kept])
    })
  })

  describe('writes and messages that overlap', () => {
    it('a write landing during a compile sends exactly one successor, which includes it', async () => {
      const first = await index('First')
      const hold = r2.holdNextVectorsPut()
      const compile = updateR2ManifestJob(transport.sent[0]!.payload, context)
      await hold.firstPutReached
      const second = await index('Second')
      const third = await index('Third')

      hold.release()
      await compile
      await deliverFrom(1)

      expect(transport.sent).toHaveLength(2)
      expect(await compiledIds()).toEqual([first, second, third].sort())
    })

    it('a redelivered message that already completed writes nothing', async () => {
      await index('One')
      await deliverFrom()
      const writesBefore = r2.writes.total

      await updateR2ManifestJob(transport.sent[0]!.payload, context)

      expect(r2.writes.total).toBe(writesBefore)
    })

    it('two concurrent deliveries of one claim schedule only one successor', async () => {
      await index('First')
      harness.clock.advance(PAST_LEASE_MS)
      await drain()
      const [original, duplicate] = transport.sent
      // Both deliveries are past the generation check before either completes.
      const firstHold = r2.holdNextVectorsPut()
      const slow = updateR2ManifestJob(original!.payload, context)
      await firstHold.firstPutReached
      const secondHold = r2.holdNextVectorsPut()
      const redundant = updateR2ManifestJob(duplicate!.payload, context)
      await secondHold.firstPutReached
      await index('Second')

      firstHold.release()
      secondHold.release()
      await Promise.all([slow, redundant])

      expect(duplicate!.payload).toEqual(original!.payload)
      expect(transport.sent).toHaveLength(3)
    })
  })

  describe('a seed with no vector table yet', () => {
    it('the first vector write creates the table and the compile includes the entry', async () => {
      await env.DB.prepare(`DROP TABLE ${vectorTableName(articleSeed)}`).run()

      const id = await index('First ever')
      await deliverFrom()

      expect(await compiledIds()).toEqual([id])
    })
  })

  describe('recovery', () => {
    it('a lost message is sent again by the drain after the lease, not before', async () => {
      const id = await index('Lost')

      await drain()
      const sentWithinLease = transport.sent.length
      harness.clock.advance(PAST_LEASE_MS)
      await drain()
      await deliverFrom(1)

      expect(sentWithinLease).toBe(1)
      expect(transport.sent).toHaveLength(2)
      expect(await compiledIds()).toEqual([id])
    })

    it('a rejected enqueue releases the claim and the next drain sends it', async () => {
      transport.state.accepting = false
      const id = await index('Rejected')
      const claimAfterRejection = (await stateRow())!.claim_expires_at
      transport.state.accepting = true

      await drain()
      await deliverFrom()

      expect(claimAfterRejection).toBe(0)
      expect(await compiledIds()).toEqual([id])
    })

    it('a compile that throws keeps the claim until it expires, then the drain recovers it', async () => {
      const id = await index('Broken')
      r2.failNextPut()
      await expect(updateR2ManifestJob(transport.sent[0]!.payload, context)).rejects.toThrow('R2 unavailable')
      expect(await stateRow()).toMatchObject({ compiled_generation: 0 }) // precondition

      harness.clock.advance(PAST_LEASE_MS)
      await drain()
      await deliverFrom(1)

      expect(await compiledIds()).toEqual([id])
      expect(await stateRow()).toEqual({ dirty_generation: 1, compiled_generation: 1, claim_expires_at: 0 })
    })

    it('a compile message for a deleted seed removes its state row', async () => {
      await index('Orphan')
      await env.DB.prepare('DELETE FROM seeds WHERE slug = ?').bind(articleSeed.slug).run()

      await deliverFrom()

      expect(await stateRow()).toBeNull()
    })

    it('the scheduled handler compiles a dirty seed when there is no queue binding', async () => {
      transport.state.accepting = false
      const id = await index('Cron')
      const execution = createExecutionContext()

      await worker.scheduled(
        createScheduledController({ scheduledTime: new Date(harness.clock.now()), cron: '* * * * *' }),
        { DB: env.DB, SEARCH_R2: env.SEARCH_R2 } as unknown as Env,
        execution,
      )
      await waitOnExecutionContext(execution)

      expect(await compiledIds()).toEqual([id])
    })
  })
})
