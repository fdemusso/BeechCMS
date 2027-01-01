// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public slice — integration tier. Covers filters that carry more values than the 100 bound parameters
 * D1 allows in one statement: relation subqueries, id arrays, `in` and `not_in`, with order, pages and total.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, TEST_PUBLISHABLE_KEY, type TestClient } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const VALUE_COUNT = 150
const PAGE_SIZE = 20

const entryId = (group: number, index: number) => `0000000${group}-0000-4000-8000-${String(index).padStart(12, '0')}`
const title = (index: number) => `Post ${String(index).padStart(3, '0')}`
const categoryIds = Array.from({ length: VALUE_COUNT }, (_, index) => entryId(1, index))

describe('public slice — filters with more than 100 values (real D1)', () => {
  let publicClient: TestClient

  // Post N has category N and lists post N-1 as related; one more post has neither.
  beforeEach(async () => {
    __resetSeedRegistryCache()
    const harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    publicClient = harness.anonymous()
    const category = env.DB.prepare(`INSERT INTO content_categories (id, slug, status, name) VALUES (?, ?, 'published', 'Tech')`)
    const post = env.DB.prepare(`INSERT INTO content_posts (id, slug, status, title, category_id) VALUES (?, ?, 'published', ?, ?)`)
    const related = env.DB.prepare('INSERT INTO rel_posts_related_posts (parent_id, target_id, position) VALUES (?, ?, 0)')
    await env.DB.batch(categoryIds.map((id, index) => category.bind(id, `category-${index}`)))
    await env.DB.batch([
      ...categoryIds.map((id, index) => post.bind(entryId(2, index), `post-${index}`, title(index), id)),
      post.bind(entryId(2, VALUE_COUNT), 'post-plain', title(VALUE_COUNT), null),
    ])
    await env.DB.batch(categoryIds.slice(1).map((_, index) => related.bind(entryId(2, index + 1), entryId(2, index))))
  })

  async function findPosts(condition: unknown, page = 1) {
    const query = new URLSearchParams({
      filter: JSON.stringify({ where: [condition] }),
      orderBy: 'title:desc',
      limit: String(PAGE_SIZE),
      page: String(page),
    })
    const response = await publicClient.get(`/api/v1/public/posts?${query}`, { headers: { 'X-API-Key': TEST_PUBLISHABLE_KEY } })
    expect(response.status, await response.clone().text()).toBe(200)
    const body = await response.json<{ data: Array<{ title: string }>; meta: { total: number } }>()
    return { titles: body.data.map((post) => post.title), total: body.meta.total }
  }

  const descending = (from: number, count: number) => Array.from({ length: count }, (_, index) => title(from - index))

  it.each([
    ['a relation subquery matching them', { field: 'category_id', op: 'in', value: { where: [{ field: 'name', op: 'eq', value: 'Tech' }] } }, VALUE_COUNT - 1, VALUE_COUNT],
    ['an array of relation ids', { field: 'category_id', op: 'in', value: categoryIds }, VALUE_COUNT - 1, VALUE_COUNT],
    ['a subquery on a multiple relation', { field: 'related_posts', op: 'in', value: { where: [{ field: 'title', op: 'starts_with', value: 'Post' }] } }, VALUE_COUNT - 1, VALUE_COUNT - 1],
    ['an array of titles', { field: 'title', op: 'in', value: categoryIds.map((_, index) => title(index)) }, VALUE_COUNT - 1, VALUE_COUNT],
  ])('pages through the posts of %s in order and counts them all', async (_label, condition, newest, total) => {
    const first = await findPosts(condition)
    const later = await findPosts(condition, 3)

    expect(first).toEqual({ titles: descending(newest, PAGE_SIZE), total })
    expect(later).toEqual({ titles: descending(newest - 2 * PAGE_SIZE, PAGE_SIZE), total })
  })

  it('leaves out every title of a long not_in', async () => {
    const found = await findPosts({ field: 'title', op: 'not_in', value: categoryIds.map((_, index) => title(index)) })

    expect(found).toEqual({ titles: [title(VALUE_COUNT)], total: 1 })
  })
})
