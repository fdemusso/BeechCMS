// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier. A submission naming a related entry that does not exist is the caller's
 * error. Real D1, because only the database's foreign keys can detect it.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, generateTimeTrapToken } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const TIME_TRAP_SECRET = 'relation-suite-time-trap-secret-0123456789'
const UNKNOWN_ID = '3f2b8c1a-7d4e-4b9a-9c2f-1a5e6d7c8b90'

const titleBranch = { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } } as const
const artistSeed = defineSeed({ slug: 'rel_artists', label: 'Artist', displayNameAlias: 'title', branches: [titleBranch] })
const artSeed = defineSeed({
  slug: 'rel_art',
  label: 'Art',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [
    titleBranch,
    { id: 'br_02', alias: 'artist', label: 'Artist', type: 'relation', targetSeed: 'rel_artists', policies: { public: true } },
    { id: 'br_03', alias: 'guests', label: 'Guests', type: 'relation', targetSeed: 'rel_artists', multiple: true, policies: { public: true } },
  ],
})

describe('public slice — add with a missing relation target (real D1)', () => {
  let harness: TestHarness
  let visitor: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [artistSeed, artSeed],
      env: { PUBLIC_TIME_TRAP_SECRET: TIME_TRAP_SECRET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.prepare('DELETE FROM public_time_trap_tokens').run()
    visitor = harness.anonymous()
  })

  it.each([
    ['a single relation', { artist: UNKNOWN_ID }],
    ['a multiple relation', { guests: [UNKNOWN_ID] }],
  ])('answers 422 relation-target-not-found for %s, stores nothing and leaves the token usable', async (_label, fields) => {
    const token = await generateTimeTrapToken(TIME_TRAP_SECRET, harness.clock, harness.clock.nowSeconds() - 2)

    const response = await visitor.post('/api/v1/public/rel_art/add', { data: { title: 'Portrait', ...fields }, _timeTrapToken: token })

    expect(response.status).toBe(422)
    const body = await response.json<{ type: string }>()
    expect(body.type).toContain('relation-target-not-found')
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_rel_art').first<{ n: number }>()
    expect(row?.n).toBe(0)
    const retry = await visitor.post('/api/v1/public/rel_art/add', { data: { title: 'Portrait' }, _timeTrapToken: token })
    expect(retry.status).toBe(201)
  })
})
