// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * createBeechWorker — integration tier (real D1 and R2). It drives the `scheduled` and `queue` handlers a
 * scaffolded project exports. Only the queue transport is a recording stub: Miniflare delivers on wall-clock
 * timers, so the test hands the recorded message to the consumer itself.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { createExecutionContext, createMessageBatch, createScheduledController, env, waitOnExecutionContext } from 'cloudflare:test'
import { defineSeed, type Branch } from '@beechcms/core'
import { CANONICAL_USERS, createTestHarness, type TestClient } from '@beechcms/testing'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import type { Env } from '../../../../types'
import { createBeechApp, createBeechWorker } from '../../../../package'

const ticketsSeed = defineSeed({
  slug: 'bw_tickets',
  label: 'bw_tickets',
  labelPlural: 'bw_tickets',
  displayNameAlias: 'title',
  allowPublicRead: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true, search: true } } as Branch,
    { id: 'br_02', alias: 'note', label: 'Note', type: 'text' } as Branch,
  ],
})

const TICK = new Date('2026-05-14T09:01:00Z')
const MEDIA_BUCKET = (env as unknown as Record<string, R2Bucket>).MEDIA_BUCKET

function recordingQueue() {
  const sent: { name: string; payload: unknown }[] = []
  return { sent, binding: { send: async (message: { name: string; payload: unknown }) => { sent.push(message) } } }
}

describe('createBeechWorker — integration (real D1, real R2)', () => {
  let queue: ReturnType<typeof recordingQueue>
  let workerEnv: Env
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    queue = recordingQueue()
    workerEnv = { ...env, QUEUE: queue.binding } as unknown as Env
    const harness = await createTestHarness({
      db: env.DB,
      seeds: [ticketsSeed],
      env: { MEDIA_BUCKET, QUEUE: queue.binding },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  it('the cron handler runs a scheduled automation, with the project hooks and the search indexing', async () => {
    const created = await admin.post('/api/content/bw_tickets', { title: 'Printer', slug: 'printer', status: 'published' })
    expect(created.status).toBe(201)
    const { id } = await created.json<{ id: string }>()
    const stored = await admin.post('/api/automations', {
      seed_slug: 'bw_tickets',
      name: 'stamp',
      triggers: [{ event: 'cron', cron: '* * * * *' }],
      actions: [{ type: 'edit_field', field: 'note', value: 'seen' }],
    })
    expect(stored.status).toBe(201)
    const worker = createBeechWorker({
      seeds: [],
      hooks: { beforeUpdate: (_id, patches) => ({ ...patches, title: 'Printer (checked)' }) },
    })
    const context = createExecutionContext()

    await worker.scheduled(createScheduledController({ scheduledTime: TICK, cron: '* * * * *' }), workerEnv, context)
    await waitOnExecutionContext(context)

    const read = await admin.get(`/api/content/bw_tickets/${id}`)
    expect(read.status).toBe(200)
    const body = await read.json<{ data: { title: string; note: string } }>()
    expect(body.data).toMatchObject({ note: 'seen', title: 'Printer (checked)' })
    expect(queue.sent).toContainEqual({ name: 'compute_vector', payload: { seedSlug: 'bw_tickets', entryId: id } })
  })

  it('the queue handler completes an import the API enqueued', async () => {
    const objectKey = `imports/${CANONICAL_USERS.admin.id}/worker.ndjson`
    await MEDIA_BUCKET.put(objectKey, '{"title":"One"}\n{"title":"Two"}\n')
    const started = await admin.post('/api/content/bw_tickets/import', { objectKey, format: 'ndjson' })
    expect(started.status).toBe(202)
    const { jobId } = await started.json<{ jobId: string }>()
    const messages = queue.sent.map((body, index) => ({ id: `m${index}`, timestamp: TICK, attempts: 1, body }))

    await createBeechWorker({ seeds: [] }).queue(createMessageBatch('beech-jobs', messages), workerEnv, createExecutionContext())

    const status = await admin.get(`/api/content/import-jobs/${jobId}`)
    expect(status.status).toBe(200)
    expect(await status.json<{ state: string }>()).toMatchObject({ state: 'completed', insertedRows: 2, failedRows: 0 })
  })
})
