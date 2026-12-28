// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Contract between `beech types generate` and the client — unit tier. The runtime assertions compare the
 * generator output with the committed fixture; the `@ts-expect-error` lines are enforced by `type-check`.
 */

import { describe, it, expect, vi } from 'vitest'
import { generateSeedTypes, type Seed } from '@beechcms/core'
import { createBeechServerClient } from './server/client.js'
import { FluentQueryBuilder } from './query-builder.js'
import type { BeechDatabase } from './generated-types.fixture.js'

const seeds: Seed[] = [
  {
    slug: 'posts',
    label: 'Post',
    displayNameAlias: 'title',
    allowPublicRead: true,
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
      { id: 'br_02', alias: 'kind', label: 'Kind', type: 'text', requiredOnCreate: true, default: 'note' },
      { id: 'br_03', alias: 'body', label: 'Body', type: 'richtext' },
      { id: 'br_04', alias: 'published_on', label: 'Published on', type: 'date' },
      { id: 'br_05', alias: 'author', label: 'Author', type: 'relation', targetSeed: 'team' },
      { id: 'br_06', alias: 'score', label: 'Score', type: 'number', policies: { classification: 'internal' } },
      { id: 'br_07', alias: 'subtitle', label: 'Subtitle', type: 'text', localized: true },
    ],
  },
  {
    slug: 'team',
    label: 'Team member',
    displayNameAlias: 'name',
    allowPublicRead: true,
    branches: [{ id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true }],
  },
  {
    slug: 'import_jobs',
    label: 'Import job',
    displayNameAlias: 'target_seed',
    branches: [{ id: 'br_01', alias: 'target_seed', label: 'Target seed', type: 'text' }],
  },
]

const config = { baseUrl: 'http://localhost', secretKey: 'beech_sk_dev' }
const builderFor = <TRow>() => new FluentQueryBuilder<TRow>({ first: vi.fn(), list: vi.fn() })

describe('generated types', () => {
  it('the generator output equals the committed fixture', async () => {
    const output = generateSeedTypes(seeds)

    await expect(output).toMatchFileSnapshot('./generated-types.fixture.ts')
  })

  it('include() accepts the public relation and rejects a non-relation and an unknown name', () => {
    const query = builderFor<BeechDatabase['posts']>()

    query.include(['author'])

    expect(query.build().get('include')).toBe('author')
    // @ts-expect-error title is not a relation
    query.include(['title'])
    // @ts-expect-error editor is not a field of the row
    query.include(['editor'])
  })

  it('include() rejects every name on a seed without relations and accepts any on an untyped client', () => {
    const team = builderFor<BeechDatabase['team']>()
    const untyped = createBeechServerClient(config).collection('posts')

    untyped.include(['anything'])

    expect(team.build().has('include')).toBe(false)
    // @ts-expect-error team has no relation to traverse
    team.include(['name'])
  })

  it('create() rejects a missing required field, an unknown field and an internal field, and accepts an omitted default', () => {
    const fetch = vi.fn()
    const posts = createBeechServerClient<BeechDatabase>({ ...config, fetch }).collection('posts')

    // Never invoked: these calls are checked by the compiler only.
    const calls = () => [
      posts.create({ title: 'Hello', author: 'id', body: { type: 'doc' } }),
      // @ts-expect-error title is required
      posts.create({ kind: 'note' }),
      // @ts-expect-error titel is not a field
      posts.create({ title: 'Hello', titel: 'x' }),
      // @ts-expect-error score is internal
      posts.create({ title: 'Hello', score: 1 }),
    ]

    expect(calls).toBeTypeOf('function')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('update() accepts a partial object and null on an optional field or locale, and rejects null on a required field', () => {
    const fetch = vi.fn()
    const posts = createBeechServerClient<BeechDatabase>({ ...config, fetch }).collection('posts')

    const calls = () => [
      posts.update('id', { published_on: '2026-01-01' }),
      posts.update('id', { body: null }),
      posts.update('id', { subtitle: { en: 'Hello', it: null } }),
      // @ts-expect-error title is required
      posts.update('id', { title: null }),
    ]

    expect(calls).toBeTypeOf('function')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('where() and select() reject _includes', () => {
    const query = builderFor<BeechDatabase['posts']>()

    query.where({ title: 'Hello' }).select(['title'])

    expect(query.build().get('fields')).toBe('title')
    // @ts-expect-error _includes only carries types
    query.where({ _includes: 'x' })
    // @ts-expect-error _includes only carries types
    query.select(['_includes'])
  })

  it('a hand-written row type still accepts any include() name and a partial create', () => {
    type Post = { title: string; views: number }
    const fetch = vi.fn()
    const posts = createBeechServerClient<{ posts: Post }>({ ...config, fetch }).collection('posts')

    posts.include(['anything'])

    const calls = () => posts.create({ views: 1 })
    expect(calls).toBeTypeOf('function')
    expect(fetch).not.toHaveBeenCalled()
  })
})
