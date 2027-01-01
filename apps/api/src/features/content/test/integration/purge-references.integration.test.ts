// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. Permanent deletion of an entry that the database will not let go
 * of: purge, bulk purge, reconcile and the retention sweep against real D1 foreign keys and a real
 * (simulated) R2 ledger. The sweep has no HTTP surface, so its act is the `runRetentionSweep` call.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, UnconfiguredPrivacyService } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { D1ContentRepository } from '../../../../shared/db/repositories/content.repository.d1'
import { D1MediaRepository } from '../../../../shared/db/repositories/media.repository.d1'
import { D1MediaUsageRepository } from '../../../../shared/db/repositories/d1-media-usage.repository'
import { D1SeedRepository } from '../../../../shared/db/repositories/seed.repository.d1'
import { D1SiteSettingsRepository } from '../../../../shared/db/repositories/site-settings.repository.d1'
import { D1MediaPurgeQueue } from '../../../../shared/db/repositories/media-purge-queue.repository.d1'
import { D1SystemStatsRepository } from '../../../../shared/db/repositories/system-stats.repository.d1'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { R2DeletionLedger } from '../../../../shared/storage/deletion-ledger'
import { R2BucketAdapter } from '../../../../shared/storage/r2-bucket'
import { runRetentionSweep } from '../../jobs/retention-sweep'

const TITLE = { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true } as const

const customerSeed = defineSeed({
  slug: 'ref_customer',
  label: 'Ref Customer',
  labelPlural: 'Ref Customers',
  displayNameAlias: 'title',
  branches: [TITLE],
})

// A required relation with no onDelete: RESTRICT.
const ticketSeed = defineSeed({
  slug: 'ref_ticket',
  label: 'Ref Ticket',
  labelPlural: 'Ref Tickets',
  displayNameAlias: 'title',
  branches: [TITLE, { id: 'br_02', alias: 'customer', label: 'Customer', type: 'relation', targetSeed: 'ref_customer', requiredOnCreate: true }],
})

const orderSeed = defineSeed({
  slug: 'ref_order',
  label: 'Ref Order',
  labelPlural: 'Ref Orders',
  displayNameAlias: 'title',
  branches: [TITLE, { id: 'br_02', alias: 'customer', label: 'Customer', type: 'relation', targetSeed: 'ref_customer', onDelete: 'CASCADE' }],
})

const lineSeed = defineSeed({
  slug: 'ref_line',
  label: 'Ref Line',
  labelPlural: 'Ref Lines',
  displayNameAlias: 'title',
  branches: [TITLE, { id: 'br_02', alias: 'order_ref', label: 'Order', type: 'relation', targetSeed: 'ref_order', onDelete: 'RESTRICT' }],
})

const listSeed = defineSeed({
  slug: 'ref_list',
  label: 'Ref List',
  labelPlural: 'Ref Lists',
  displayNameAlias: 'title',
  branches: [TITLE, { id: 'br_02', alias: 'members', label: 'Members', type: 'relation', multiple: true, targetSeed: 'ref_customer', onDelete: 'RESTRICT' }],
})

const SEEDS = [customerSeed, ticketSeed, orderSeed, lineSeed, listSeed]

interface ReferenceProblem {
  type: string
  errors: { field: string; received: string }[]
}

describe('content slice — purge of a referenced entry (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  const mediaBucket = () => (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: SEEDS,
      env: { MEDIA_BUCKET: mediaBucket() },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    // The harness clears tables in seed order and swallows the foreign key error, so referencing rows go first here.
    for (const seed of [...SEEDS].reverse()) await harness.db.prepare(`DELETE FROM content_${seed.slug}`).run()
    admin = await harness.asUser('admin')
  })

  async function createEntry(seedSlug: string, title: string, fields: Record<string, string> = {}): Promise<string> {
    const created = await admin.post(`/api/content/${seedSlug}`, { title, slug: title.toLowerCase(), ...fields })
    expect(created.status).toBe(201)
    return (await created.json<{ id: string }>()).id
  }

  async function trash(seedSlug: string, id: string): Promise<void> {
    const deleted = await admin.delete(`/api/content/${seedSlug}/${id}`)
    expect(deleted.status).toBe(200)
  }

  /** A trashed customer that a trashed ticket still points to. */
  async function blockedCustomer(title: string): Promise<string> {
    const customer = await createEntry('ref_customer', title)
    const ticket = await createEntry('ref_ticket', `${title}-ticket`, { customer })
    await trash('ref_ticket', ticket)
    await trash('ref_customer', customer)
    return customer
  }

  async function freeCustomer(title: string): Promise<string> {
    const customer = await createEntry('ref_customer', title)
    await trash('ref_customer', customer)
    return customer
  }

  async function exists(seedSlug: string, id: string): Promise<boolean> {
    const row = await harness.db.prepare(`SELECT 1 AS n FROM content_${seedSlug} WHERE id = ?`).bind(id).first()
    return row !== null
  }

  async function inLedger(seedSlug: string, id: string): Promise<boolean> {
    return (await mediaBucket().head(`_deletion-ledger/${seedSlug}/${id}.json`)) !== null
  }

  it('DELETE ?purge=true answers 409 naming the required relation and records no erasure', async () => {
    const customer = await blockedCustomer('Acme')

    const response = await admin.delete(`/api/content/ref_customer/${customer}?purge=true`)

    expect(response.status).toBe(409)
    const body = await response.json<ReferenceProblem>()
    expect(body.type).toBe('https://beechcms.dev/problems/relation-in-use')
    expect(body.errors).toMatchObject([{ field: 'ref_ticket.customer', received: '1 referencing entries' }])
    expect(await exists('ref_customer', customer)).toBe(true)
    expect(await inLedger('ref_customer', customer)).toBe(false)
  })

  it('DELETE ?purge=true tells trashed references from active ones', async () => {
    const customer = await createEntry('ref_customer', 'Mixed')
    const ticket = await createEntry('ref_ticket', 'Mixed-trashed', { customer })
    await createEntry('ref_ticket', 'Mixed-active', { customer })
    await createEntry('ref_list', 'Mixed-list')
    await harness.db.prepare("INSERT INTO rel_ref_list_members (parent_id, target_id) SELECT id, ? FROM content_ref_list WHERE slug = 'mixed-list'").bind(customer).run()
    await harness.db.prepare("UPDATE content_ref_list SET deleted_at = 1 WHERE slug = 'mixed-list'").run()
    await trash('ref_ticket', ticket)
    await harness.db.prepare('UPDATE content_ref_customer SET deleted_at = 1 WHERE id = ?').bind(customer).run()

    const response = await admin.delete(`/api/content/ref_customer/${customer}?purge=true`)

    expect(response.status).toBe(409)
    const body = await response.json<ReferenceProblem>()
    expect(body.errors).toHaveLength(2)
    expect(body.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'ref_ticket.customer', references: { active: 1, trashed: 1 } }),
      expect.objectContaining({ field: 'ref_list.members', references: { active: 0, trashed: 1 } }),
    ]))
  })

  it('a restricting reference behind a cascading one blocks the purge before anything is deleted', async () => {
    const customer = await createEntry('ref_customer', 'Chain')
    const order = await createEntry('ref_order', 'Order', { customer })
    await createEntry('ref_line', 'Line', { order_ref: order })
    await harness.db.prepare('UPDATE content_ref_customer SET deleted_at = 1 WHERE id = ?').bind(customer).run()

    const response = await admin.delete(`/api/content/ref_customer/${customer}?purge=true`)

    expect(response.status).toBe(409)
    const body = await response.json<ReferenceProblem>()
    expect(body.errors).toMatchObject([{ field: 'ref_line.order_ref' }])
    expect(await exists('ref_order', order)).toBe(true)
    expect(await inLedger('ref_customer', customer)).toBe(false)
  })

  it('a restricting multiple relation is named after its seed and field', async () => {
    const customer = await createEntry('ref_customer', 'Member')
    const list = await admin.post('/api/content/ref_list', { title: 'List', slug: 'list', members: [customer] })
    expect(list.status).toBe(201)
    await harness.db.prepare('UPDATE content_ref_customer SET deleted_at = 1 WHERE id = ?').bind(customer).run()

    const response = await admin.delete(`/api/content/ref_customer/${customer}?purge=true`)

    expect(response.status).toBe(409)
    const body = await response.json<ReferenceProblem>()
    expect(body.errors).toMatchObject([{ field: 'ref_list.members', received: '1 referencing entries' }])
    expect(await inLedger('ref_customer', customer)).toBe(false)
  })

  it('bulk purge erases the free entry and reports the referenced one as a 409', async () => {
    const blocked = await blockedCustomer('Held')
    const free = await freeCustomer('Free')

    const response = await admin.post('/api/content/ref_customer/trash/bulk-purge', { ids: [blocked, free] })

    expect(response.status).toBe(200)
    const body = await response.json<{ succeeded: string[]; failed: { id: string; problem: { status: number; type: string } }[] }>()
    expect(body.succeeded).toEqual([free])
    expect(body.failed).toMatchObject([{ id: blocked, problem: { status: 409, type: 'relation-in-use' } }])
    expect(await inLedger('ref_customer', blocked)).toBe(false)
  })

  it('reconcile skips a referenced entry, reports it and erases the rest', async () => {
    const blocked = await blockedCustomer('Kept')
    const free = await freeCustomer('Gone')
    const ledger = new R2DeletionLedger(new R2BucketAdapter(mediaBucket(), ''))
    for (const entryId of [blocked, free]) {
      await ledger.append({ seedSlug: 'ref_customer', entryId, entrySlug: null, purgedAt: 1, actorId: null, reason: 'purge' })
    }

    const response = await admin.post('/api/content/ref_customer/trash/reconcile', {})

    expect(response.status).toBe(200)
    const body = await response.json<{ repurged: string[]; blocked: { id: string; references: { field: string; total: number; trashed: number }[] }[] }>()
    expect(body.repurged).toEqual([free])
    expect(body.blocked).toEqual([{ id: blocked, references: [{ field: 'ref_ticket.customer', total: 1, trashed: 1 }] }])
    expect(await exists('ref_customer', blocked)).toBe(true)
  })

  it('the retention sweep leaves a referenced entry out instead of failing on it', async () => {
    const blocked = await blockedCustomer('Stuck')
    const free = await freeCustomer('Old')
    const bucket = new R2BucketAdapter(mediaBucket(), '')

    // Time is passed explicitly: advancing the harness clock would expire the fake auth tokens.
    const result = await runRetentionSweep(
      {
        repository: new D1ContentRepository(env.DB, undefined, undefined, undefined, new R2DeletionLedger(bucket), harness.clock),
        siteSettingsRepository: new D1SiteSettingsRepository(env.DB),
        seeds: [customerSeed],
        mediaUsageRepository: new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), new UnconfiguredPrivacyService()),
        media: {
          var: {
            bucket,
            mediaRepository: new D1MediaRepository(env.DB),
            systemStatsRepository: new D1SystemStatsRepository(env.DB),
            mediaPurgeQueue: new D1MediaPurgeQueue(env.DB, harness.clock),
          },
        },
      },
      harness.clock.nowSeconds() + 15 * 86_400,
    )

    expect(result).toEqual({ purged: [{ seedSlug: 'ref_customer', id: free }], failed: [] })
    expect(await exists('ref_customer', blocked)).toBe(true)
    expect(await inLedger('ref_customer', blocked)).toBe(false)
  })

  it('the entry can be purged once the referencing entry is gone', async () => {
    const customer = await createEntry('ref_customer', 'Later')
    const ticket = await createEntry('ref_ticket', 'Ticket', { customer })
    await trash('ref_ticket', ticket)
    await trash('ref_customer', customer)
    const purgedTicket = await admin.delete(`/api/content/ref_ticket/${ticket}?purge=true`)
    expect(purgedTicket.status).toBe(200)

    const response = await admin.delete(`/api/content/ref_customer/${customer}?purge=true`)

    expect(response.status).toBe(200)
    expect(await exists('ref_customer', customer)).toBe(false)
  })
})
