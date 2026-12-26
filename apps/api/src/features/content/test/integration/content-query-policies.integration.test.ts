// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. A field the response conceals must not be usable to filter, sort or
 * facet the entries either: the match count, the row order and the tag list all reveal its value.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const contactsSeed = defineSeed({
  slug: 'policy_contacts',
  label: 'Contact',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'pin', label: 'Pin', type: 'text', policies: { visibility: 'hidden' } },
    { id: 'br_03', alias: 'phone', label: 'Phone', type: 'text', policies: { visibility: 'masked' } },
    { id: 'br_04', alias: 'flags', label: 'Flags', type: 'tags', policies: { visibility: 'hidden' } },
    { id: 'br_05', alias: 'topics', label: 'Topics', type: 'tags' },
    { id: 'br_06', alias: 'stage', label: 'Stage', type: 'tags', multiple: false, options: [{ value: 'open', color: '#3b82f6' }] },
  ],
})

const filterBy = (columnId: string, op: string, value: string) =>
  encodeURIComponent(JSON.stringify([{ columnId, type: 'text', conditions: [{ op, value }] }]))

describe('content slice — query policies (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [contactsSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    const created = await admin.post('/api/content/policy_contacts', {
      title: 'Alice', slug: 'alice', pin: '4711', phone: '+39123', flags: ['vip'], topics: ['news'],
    })
    expect(created.status).toBe(201) // precondition
  })

  it.each([
    ['a hidden field', `/api/content/policy_contacts?filters=${filterBy('pin', 'contains', '47')}`, 'pin'],
    ['a masked field', `/api/content/policy_contacts?filters=${filterBy('phone', 'eq', '+39123')}`, 'phone'],
    ['a hidden field in an export', `/api/content/policy_contacts/export?filters=${filterBy('pin', 'eq', '4711')}`, 'pin'],
    ['a hidden field as the sort column', '/api/content/policy_contacts?sortBy=pin', 'pin'],
  ])('refuses %s with 400 content-field-not-queryable', async (_label, path, field) => {
    const response = await admin.get(path)

    expect(response.status).toBe(400)
    const body = await response.json<{ type: string; errors: Array<{ field: string }> }>()
    expect(body.type).toContain('content-field-not-queryable')
    expect(body.errors.map((error) => error.field)).toEqual([field])
  })

  it('refuses a hidden field in the engine filter format of a kanban column', async () => {
    const filters = encodeURIComponent(JSON.stringify([{ column: 'pin', type: 'text', conditions: [{ op: 'starts_with', value: '4' }] }]))

    const response = await admin.get(`/api/content/policy_contacts?kanbanAxis=br_06&filters=${filters}`)

    expect(response.status).toBe(400)
    const body = await response.json<{ type: string }>()
    expect(body.type).toContain('content-field-not-queryable')
  })

  it('still filters by a visible field', async () => {
    const response = await admin.get(`/api/content/policy_contacts?filters=${filterBy('title', 'eq', 'Alice')}`)

    expect(response.status).toBe(200)
    const body = await response.json<{ total: number }>()
    expect(body.total).toBe(1)
  })

  it('leaves the values of a hidden tags field out of the facets', async () => {
    const response = await admin.get('/api/content/policy_contacts/facets')

    expect(response.status).toBe(200)
    const body = await response.json<{ tagsByColumnId: Record<string, string[]> }>()
    expect(body.tagsByColumnId).toEqual({ topics: ['news'], stage: [] })
  })
})
