// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * createBeechWorker — integration tier (real D1, real PrivacyService). A protected field written by
 * background work (`scheduled` and `queue`) is stored sealed, exactly as a request stores it.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { createExecutionContext, createMessageBatch, createScheduledController, env, waitOnExecutionContext } from 'cloudflare:test'
import { defineSeed, PrivacyService, SystemIdGenerator, type Branch, type JobHandler } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { D1ContentRepository } from '../../../../shared/db/repositories/content.repository.d1'
import type { Env } from '../../../../types'
import { createBeechApp, createBeechWorker } from '../../../../package'

const MASTER_KEY = 'integration-background-privacy-master-key'

const contactsSeed = defineSeed({
  slug: 'bw_contacts',
  label: 'bw_contacts',
  labelPlural: 'bw_contacts',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true } as Branch,
    { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential' } } as Branch,
  ],
})

const TICK = new Date('2026-05-14T09:01:00Z')
const MEDIA_BUCKET = (env as unknown as Record<string, R2Bucket>).MEDIA_BUCKET
const privacy = new PrivacyService(MASTER_KEY)

describe('createBeechWorker and protected fields (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let workerEnv: Env

  beforeEach(async () => {
    __resetSeedRegistryCache()
    workerEnv = { ...env, PRIVACY_MASTER_KEY: MASTER_KEY, QUEUE: undefined } as unknown as Env
    harness = await createTestHarness({
      db: env.DB,
      seeds: [contactsSeed],
      env: { MEDIA_BUCKET, PRIVACY_MASTER_KEY: MASTER_KEY },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  function storedContact(id: string) {
    return harness.db
      .prepare('SELECT email, email_bidx FROM content_bw_contacts WHERE id = ?')
      .bind(id)
      .first<{ email: string; email_bidx: string | null }>()
  }

  it('a cron automation stores the value of a confidential field encrypted, with its blind index', async () => {
    const created = await admin.post('/api/content/bw_contacts', { title: 'Ada', slug: 'ada', email: 'old@example.com' })
    expect(created.status).toBe(201)
    const { id } = await created.json<{ id: string }>()
    const stored = await admin.post('/api/automations', {
      seed_slug: 'bw_contacts',
      name: 'reset-email',
      triggers: [{ event: 'cron', cron: '* * * * *' }],
      actions: [{ type: 'edit_field', field: 'email', value: 'new@example.com' }],
    })
    expect(stored.status).toBe(201)
    const context = createExecutionContext()

    await createBeechWorker({ seeds: [] }).scheduled(
      createScheduledController({ scheduledTime: TICK, cron: '* * * * *' }), workerEnv, context,
    )
    await waitOnExecutionContext(context)

    const row = await storedContact(id)
    expect(row?.email).toMatch(/^v1:/)
    expect(await privacy.decrypt(row!.email)).toBe('new@example.com')
    expect(row?.email_bidx).toBe(await privacy.hash('new@example.com'))
  })

  it('a queue job stores the value of a confidential field encrypted, with its blind index', async () => {
    const id = SystemIdGenerator.uuid()
    const writeContact: JobHandler<null> = async (_payload, context) => {
      await context.repository.create(contactsSeed, id, 'grace', 'draft', { title: 'Grace', email: 'grace@example.com' })
    }
    const messages = [{ id: 'm1', timestamp: TICK, attempts: 1, body: { name: 'write_contact', payload: null } }]

    await createBeechWorker({ seeds: [], jobs: { write_contact: writeContact } })
      .queue(createMessageBatch('beech-jobs', messages), workerEnv, createExecutionContext())

    const row = await storedContact(id)
    expect(row?.email).toMatch(/^v1:/)
    expect(await privacy.decrypt(row!.email)).toBe('grace@example.com')
    expect(row?.email_bidx).toBe(await privacy.hash('grace@example.com'))
  })

  it('a repository built without a privacy service refuses to write a protected field and stores nothing', async () => {
    const repository = new D1ContentRepository(env.DB)

    const write = repository.create(contactsSeed, SystemIdGenerator.uuid(), 'plain', 'draft', { title: 'Plain', email: 'plain@example.com' })

    await expect(write).rejects.toThrow(/PRIVACY_MASTER_KEY/)
    const row = await harness.db.prepare("SELECT COUNT(*) AS n FROM content_bw_contacts WHERE slug = 'plain'").first<{ n: number }>()
    expect(row?.n).toBe(0)
  })
})
