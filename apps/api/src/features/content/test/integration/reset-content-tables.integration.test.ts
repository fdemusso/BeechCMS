// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. `resetContentTables`, the harness step that empties content tables
 * between tests, against the real D1 foreign keys that make the order of the deletions matter.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type Seed } from '@beechcms/core'
import { createEntryWith, createTestHarness, resetContentTables, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const TITLE = { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true } as const

const customerSeed = defineSeed({
  slug: 'rst_customer',
  label: 'Reset Customer',
  labelPlural: 'Reset Customers',
  displayNameAlias: 'title',
  branches: [TITLE],
})

// A required relation with no onDelete: RESTRICT.
const ticketSeed = defineSeed({
  slug: 'rst_ticket',
  label: 'Reset Ticket',
  labelPlural: 'Reset Tickets',
  displayNameAlias: 'title',
  branches: [TITLE, { id: 'br_02', alias: 'customer', label: 'Customer', type: 'relation', targetSeed: 'rst_customer', requiredOnCreate: true }],
})

const folderSeed = defineSeed({
  slug: 'rst_folder',
  label: 'Reset Folder',
  labelPlural: 'Reset Folders',
  displayNameAlias: 'title',
  branches: [TITLE, { id: 'br_02', alias: 'parent', label: 'Parent', type: 'relation', targetSeed: 'rst_folder', onDelete: 'RESTRICT' }],
})

const SEEDS = [customerSeed, ticketSeed, folderSeed]

describe('resetContentTables', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: SEEDS,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  async function rowCount(seed: Seed): Promise<number> {
    const row = await harness.db.prepare(`SELECT COUNT(*) AS n FROM content_${seed.slug}`).first<{ n: number }>()
    return row?.n ?? 0
  }

  async function createTicket(): Promise<void> {
    const customer = await createEntryWith(admin, 'rst_customer', { title: 'Acme' })
    await createEntryWith(admin, 'rst_ticket', { title: 'Broken', customer })
  }

  // The referenced seed comes first in the list, the order that used to leave its rows behind.
  it('empties a table that a later seed references through a required relation', async () => {
    await createTicket()

    await resetContentTables(harness.db, [customerSeed, ticketSeed])

    expect(await rowCount(customerSeed)).toBe(0)
    expect(await rowCount(ticketSeed)).toBe(0)
  })

  it('empties a table whose rows reference each other', async () => {
    const root = await createEntryWith(admin, 'rst_folder', { title: 'Root' })
    await createEntryWith(admin, 'rst_folder', { title: 'Child', parent: root })

    await resetContentTables(harness.db, [folderSeed])

    expect(await rowCount(folderSeed)).toBe(0)
  })

  it('rejects when rows of a seed outside the list keep a table from being cleared', async () => {
    await createTicket()

    const result = resetContentTables(harness.db, [customerSeed])

    await expect(result).rejects.toThrow('content_rst_customer')
    expect(await rowCount(customerSeed)).toBe(1)
  })

  it('skips the tables a seed does not have', async () => {
    const result = resetContentTables(harness.db, [{ ...customerSeed, slug: 'rst_never_provisioned' }])

    await expect(result).resolves.toBeUndefined()
  })
})
