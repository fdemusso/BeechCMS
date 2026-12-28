// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier. An anonymous submission may name only related entries an anonymous reader can
 * reach; any other id answers exactly as one that does not exist. A secret-key write is bound by the database's
 * foreign keys only. Real D1, because publication, trash and foreign keys all live there.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, generateTimeTrapToken } from '@beechcms/core'
import { createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const TIME_TRAP_SECRET = 'relation-suite-time-trap-secret-0123456789'
const UNKNOWN_ID = '3f2b8c1a-7d4e-4b9a-9c2f-1a5e6d7c8b90'

const titleBranch = { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } } as const
const artistSeed = defineSeed({ slug: 'rel_artists', label: 'Artist', displayNameAlias: 'title', allowPublicRead: true, branches: [titleBranch] })
const staffSeed = defineSeed({ slug: 'rel_staff', label: 'Staff', displayNameAlias: 'title', branches: [titleBranch] })
const artSeed = defineSeed({
  slug: 'rel_art',
  label: 'Art',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [
    titleBranch,
    { id: 'br_02', alias: 'artist', label: 'Artist', type: 'relation', targetSeed: 'rel_artists', policies: { public: true } },
    { id: 'br_03', alias: 'guests', label: 'Guests', type: 'relation', targetSeed: 'rel_artists', multiple: true, policies: { public: true } },
    { id: 'br_04', alias: 'curator', label: 'Curator', type: 'relation', targetSeed: 'rel_staff', policies: { public: true } },
  ],
})

describe('public slice — add with relation targets (real D1)', () => {
  let harness: TestHarness
  let visitor: TestClient
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [artistSeed, staffSeed, artSeed],
      env: { PUBLIC_TIME_TRAP_SECRET: TIME_TRAP_SECRET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM public_time_trap_tokens').run()
    visitor = harness.anonymous()
    admin = await harness.asUser('admin')
  })

  async function createEntry(seed: string, title: string, status = 'published'): Promise<string> {
    const created = await admin.post(`/api/content/${seed}`, { title, status })
    expect(created.status).toBe(201)
    return (await created.json<{ id: string }>()).id
  }

  async function submit(fields: Record<string, unknown>, age: number, headers: Record<string, string> = {}) {
    const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - age)
    const body = { data: { title: 'Portrait', ...fields }, _timeTrapToken: token }
    return { token, response: await visitor.post('/api/v1/public/rel_art/add', body, { headers }) }
  }

  const countArt = async () => (await harness.db.prepare('SELECT COUNT(*) AS n FROM content_rel_art').first<{ n: number }>())?.n

  // The idempotency table outlives a test, so each case holds its own key.
  it.each([
    ['a single relation', { artist: UNKNOWN_ID }, 'unknown-single'],
    ['a multiple relation', { guests: [UNKNOWN_ID] }, 'unknown-multiple'],
  ])('answers 422 relation-target-not-found for %s, stores nothing and holds neither token nor key', async (_label, fields, key) => {
    const { token, response } = await submit(fields, 2, { 'Idempotency-Key': key })

    expect(response.status).toBe(422)
    expect((await response.json<{ type: string }>()).type).toBe('https://beechcms.dev/problems/relation-target-not-found')
    expect(await countArt()).toBe(0)
    const retry = await visitor.post('/api/v1/public/rel_art/add', { data: { title: 'Portrait' }, _timeTrapToken: token }, { headers: { 'Idempotency-Key': key } })
    expect(retry.status).toBe(201)
  })

  it('answers a draft, a trashed or a non-readable target exactly as an unknown id', async () => {
    const published = await createEntry('rel_artists', 'Published')
    const draft = await createEntry('rel_artists', 'Draft', 'draft')
    const trashed = await createEntry('rel_artists', 'Trashed')
    expect((await admin.delete(`/api/content/rel_artists/${trashed}`)).status).toBe(200)
    const staff = await createEntry('rel_staff', 'Curator')
    const unknown = await (await submit({ artist: UNKNOWN_ID }, 3)).response.json()
    const hidden = [{ artist: draft }, { artist: trashed }, { guests: [published, draft] }, { curator: staff }]

    const responses = []
    for (const [index, fields] of hidden.entries()) responses.push((await submit(fields, 4 + index)).response)

    for (const response of responses) {
      expect(response.status).toBe(422)
      expect(await response.json()).toEqual(unknown)
    }
    expect(await countArt()).toBe(0)
  })

  it('accepts published targets of a public-read Seed, more than one query can bind', async () => {
    const guests: string[] = []
    for (let index = 0; index < 101; index++) guests.push(await createEntry('rel_artists', `Guest ${index}`))

    const { response } = await submit({ artist: guests[0], guests }, 2)

    expect(response.status).toBe(201)
    expect(await countArt()).toBe(1)
  })

  it('lets a secret-key write name a draft or a non-readable target', async () => {
    const draft = await createEntry('rel_artists', 'Draft', 'draft')
    const staff = await createEntry('rel_staff', 'Curator')
    const trusted = visitor.withHeaders({ 'X-API-Key': TEST_SECRET_KEY })

    const response = await trusted.post('/api/v1/public/rel_art/add', { title: 'Portrait', artist: draft, curator: staff })

    expect(response.status).toBe(201)
    expect(await countArt()).toBe(1)
  })
})
