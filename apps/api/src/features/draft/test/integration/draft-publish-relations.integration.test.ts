// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Draft slice — relation validation on publish, integration tier. Pins which missing target is
 * reported (single fields in field order, then multi fields in field and list order) and its exact
 * detail, which is why the message text is asserted here.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const people = defineSeed({
  slug: 'pub_people', label: 'Person', displayNameAlias: 'name',
  branches: [{ id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true }],
})
const topics = defineSeed({
  slug: 'pub_topics', label: 'Topic', displayNameAlias: 'name',
  branches: [{ id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true }],
})
const articles = defineSeed({
  slug: 'pub_articles', label: 'Article', displayNameAlias: 'title', allowDrafts: true,
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'reviewers', label: 'Reviewers', type: 'relation', targetSeed: 'pub_people', multiple: true },
    { id: 'br_03', alias: 'author', label: 'Author', type: 'relation', targetSeed: 'pub_people' },
    { id: 'br_04', alias: 'topic', label: 'Topic', type: 'relation', targetSeed: 'pub_topics' },
    { id: 'br_05', alias: 'editor', label: 'Editor', type: 'relation', targetSeed: 'pub_people' },
    { id: 'br_06', alias: 'subjects', label: 'Subjects', type: 'relation', targetSeed: 'pub_topics', multiple: true },
    { id: 'br_07', alias: 'thanks', label: 'Thanks', type: 'relation', targetSeed: 'pub_people', multiple: true },
  ],
})

const MISSING_A = '00000000-0000-4000-8000-00000000000a'
const MISSING_B = '00000000-0000-4000-8000-00000000000b'

interface Article {
  title: string
  author: string | null
  topic: string | null
  editor: string | null
  reviewers: string[]
  subjects: string[]
  thanks: string[]
}

describe('draft slice — relation validation on publish (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let articleId: string
  let ada: string
  let bob: string
  let physics: string

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [people, topics, articles],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    ada = await create('pub_people', { name: 'Ada' })
    bob = await create('pub_people', { name: 'Bob' })
    physics = await create('pub_topics', { name: 'Physics' })
    articleId = await create('pub_articles', { title: 'Original', status: 'published' })
  })

  async function create(slug: string, body: Record<string, unknown>): Promise<string> {
    const created = await admin.post(`/api/content/${slug}`, body)
    expect(created.status).toBe(201) // precondition
    return (await created.json<{ id: string }>()).id
  }

  async function saveDraft(body: Record<string, unknown>): Promise<void> {
    const saved = await admin.put(`/api/content/pub_articles/${articleId}/draft`, { title: 'Drafted', ...body })
    expect(saved.status).toBe(200) // precondition
  }

  function publish(): Promise<Response> {
    return admin.post(`/api/content/pub_articles/${articleId}/draft/publish`)
  }

  async function liveArticle(): Promise<Article> {
    const response = await admin.get(`/api/content/pub_articles/${articleId}`)
    return (await response.json<{ data: Article }>()).data
  }

  async function expectMissing(response: Response, field: string, target: string, id: string): Promise<void> {
    expect(response.status).toBe(422)
    const body = await response.json<{ type: string; detail: string }>()
    expect(body.type).toBe('https://beechcms.dev/problems/relation-target-not-found')
    expect(body.detail).toBe(`Field '${field}' references '${target}' id='${id}' which does not exist or is in the Trash`)
    expect((await liveArticle()).title).toBe('Original')
    expect((await admin.get(`/api/content/pub_articles/${articleId}/draft`)).status).toBe(200)
  }

  // Direct inserts: a hundred calls to the create route would outlast the default test timeout.
  async function insertPeople(ids: string[]): Promise<void> {
    await harness.db.batch(
      ids.map((id, i) =>
        harness.db.prepare('INSERT INTO content_pub_people (id, slug, name) VALUES (?, ?, ?)').bind(id, `bulk-${i}`, `Bulk ${i}`),
      ),
    )
  }

  function bulkIds(count: number): string[] {
    return Array.from({ length: count }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
  }

  it('publishes every relation field when all targets exist, keeping list order', async () => {
    await saveDraft({ author: ada, editor: ada, topic: physics, reviewers: [bob, ada], subjects: [physics], thanks: [ada] })

    const response = await publish()

    expect(response.status).toBe(200)
    expect(await liveArticle()).toMatchObject({
      title: 'Drafted', author: ada, editor: ada, topic: physics,
      reviewers: [bob, ada], subjects: [physics], thanks: [ada],
    })
  })

  it('publishes a draft whose relation fields are all empty', async () => {
    await saveDraft({ reviewers: [], subjects: [], thanks: [] })

    const response = await publish()

    expect(response.status).toBe(200)
    expect(await liveArticle()).toMatchObject({ title: 'Drafted', reviewers: [], subjects: [], thanks: [] })
  })

  it('accepts unpublished targets', async () => {
    const unpublished = await create('pub_people', { name: 'Unpublished', status: 'draft' })
    await saveDraft({ author: unpublished, reviewers: [unpublished] })

    const response = await publish()

    expect(response.status).toBe(200)
    expect(await liveArticle()).toMatchObject({ author: unpublished, reviewers: [unpublished] })
  })

  it.each([
    ['a single field', 'author', (id: string) => ({ author: id })],
    ['a list', 'reviewers', (id: string) => ({ reviewers: [ada, id] })],
  ])('refuses a target of %s that is in the Trash, and accepts it once restored', async (_case, alias, draftOf) => {
    const trashed = await create('pub_people', { name: 'Trashed' })
    await saveDraft(draftOf(trashed))
    expect((await admin.delete(`/api/content/pub_people/${trashed}`)).status).toBe(200) // precondition

    await expectMissing(await publish(), alias, 'pub_people', trashed)

    expect((await admin.post(`/api/content/pub_people/${trashed}/restore`)).status).toBe(200)
    expect((await publish()).status).toBe(200)
  })

  it('reports the one missing target of a single field', async () => {
    await saveDraft({ author: ada, topic: MISSING_A, editor: bob, reviewers: [ada] })

    const response = await publish()

    await expectMissing(response, 'topic', 'pub_topics', MISSING_A)
  })

  it('reports the one missing target in the middle of a list', async () => {
    await saveDraft({ reviewers: [ada, MISSING_A, bob] })

    const response = await publish()

    await expectMissing(response, 'reviewers', 'pub_people', MISSING_A)
  })

  it('reports a missing single target before any missing list target, in field order', async () => {
    await saveDraft({ reviewers: [MISSING_A], editor: MISSING_A, author: MISSING_B })

    const response = await publish()

    await expectMissing(response, 'author', 'pub_people', MISSING_B)
  })

  it('reports the first missing list target by field order, then by list position', async () => {
    await saveDraft({ thanks: [MISSING_A], subjects: [physics, MISSING_B, MISSING_A] })

    const response = await publish()

    await expectMissing(response, 'subjects', 'pub_topics', MISSING_B)
  })

  it('reports an id that exists in another content type as missing', async () => {
    await saveDraft({ reviewers: [ada], subjects: [ada] })

    const response = await publish()

    await expectMissing(response, 'subjects', 'pub_topics', ada)
  })

  it('publishes the same target referenced by several fields', async () => {
    await saveDraft({ author: ada, editor: ada, reviewers: [ada], thanks: [ada] })

    const response = await publish()

    expect(response.status).toBe(200)
    expect(await liveArticle()).toMatchObject({ author: ada, editor: ada, reviewers: [ada], thanks: [ada] })
  })

  it('refuses a list naming the same target twice when the draft is saved, before publish', async () => {
    const response = await admin.put(`/api/content/pub_articles/${articleId}/draft`, { title: 'Drafted', reviewers: [ada, ada] })

    expect(response.status).toBe(400)
    const body = await response.json<{ errors: Array<{ field: string; expected: string }> }>()
    expect(body.errors[0]).toMatchObject({ field: 'reviewers', expected: 'unique-relation-ids' })
    expect((await admin.get(`/api/content/pub_articles/${articleId}/draft`)).status).toBe(404)
  })

  it('publishes more than 100 targets in one list, keeping their order', async () => {
    const ids = bulkIds(120).reverse()
    await insertPeople(ids)
    await saveDraft({ reviewers: ids, author: ada })

    const response = await publish()

    expect(response.status).toBe(200)
    expect((await liveArticle()).reviewers).toEqual(ids)
  })

  it('reports the first missing target beyond the hundredth position', async () => {
    const ids = bulkIds(101)
    await insertPeople(ids)
    await saveDraft({ reviewers: [...ids, MISSING_B, MISSING_A] })

    const response = await publish()

    await expectMissing(response, 'reviewers', 'pub_people', MISSING_B)
  })
})
