// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — activity log and protected labels, integration tier. The log and the notifications are copies
 * read without the field's policy, so the value of a protected field is never written to them. Real D1 with the
 * real PrivacyService.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const SECRET = 'Halcyon'

const patients = defineSeed({
  slug: 'sealed_patients', label: 'Patient', displayNameAlias: 'title', allowDrafts: true, allowPublicPost: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { classification: 'confidential' } },
  ],
})

// A kanban board needs a content type without drafts.
const cases = defineSeed({
  slug: 'sealed_cases', label: 'Case', displayNameAlias: 'name',
  branches: [
    { id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true, policies: { classification: 'restricted' } },
    { id: 'br_02', alias: 'stage', label: 'Stage', type: 'tags', multiple: false, options: [{ value: 'open', color: '#3b82f6' }, { value: 'closed', color: '#ef4444' }] },
  ],
})

describe('content slice — protected labels in the activity log (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [patients, cases],
      env: { PRIVACY_MASTER_KEY: 'integration-activity-title-master-key' },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  async function create(seed: string, body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(`/api/content/${seed}`, body)
    expect(created.status).toBe(201)
    return (await created.json<{ id: string }>()).id
  }

  async function loggedDetails(entryId: string): Promise<string[]> {
    const rows = await harness.db.prepare('SELECT details FROM activity_logs WHERE entity_id = ?').bind(entryId).all<{ details: string }>()
    return rows.results.map((row) => row.details)
  }

  it('logs create, edit, draft, trash and restore without the protected value', async () => {
    const id = await create('sealed_patients', { title: SECRET })
    const path = `/api/content/sealed_patients/${id}`

    const statuses = [
      (await admin.put(path, { title: `${SECRET} two`, status: 'published' })).status,
      (await admin.put(`${path}/draft`, { title: `${SECRET} draft` })).status,
      (await admin.post(`${path}/draft/publish`, {})).status,
      (await admin.put(`${path}/draft`, { title: `${SECRET} again` })).status,
      (await admin.delete(`${path}/draft`)).status,
      (await admin.delete(path)).status,
      (await admin.post(`${path}/restore`, {})).status,
    ]

    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 200])
    const details = await loggedDetails(id)
    expect(details).toHaveLength(8)
    expect(details.join()).not.toContain(SECRET)
  })

  it('logs a kanban move without the protected value', async () => {
    const id = await create('sealed_cases', { name: SECRET, stage: ['open'] })

    const response = await admin.patch(`/api/content/sealed_cases/${id}/kanban-move`, { axisBranchId: 'br_02', axis: { value: 'closed' }, position: 'a1' })

    expect(response.status).toBe(200)
    const details = await loggedDetails(id)
    expect(details).toHaveLength(2)
    expect(details.join()).not.toContain(SECRET)
  })

  it('logs and notifies a public submission without the protected value', async () => {
    const trusted = harness.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY })

    const response = await trusted.post('/api/v1/public/sealed_patients/add', { data: { title: SECRET } })

    expect(response.status).toBe(201)
    const { id } = await response.json<{ id: string }>()
    const details = await loggedDetails(id)
    expect(details).toHaveLength(1)
    expect(details.join()).not.toContain(SECRET)
    const notified = await harness.db.prepare('SELECT title, message FROM notifications').all()
    expect(JSON.stringify(notified.results)).not.toContain(SECRET)
  })
})
