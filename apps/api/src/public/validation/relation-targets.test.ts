// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { defineSeed, type Seed } from '@beechcms/core'
import { StaticContentRepository } from '../../../test/mocks/static-content.repository'
import { namesOnlyPublicTargets } from './relation-targets'

const title = { id: 'br_01', alias: 'title', label: 'Title', type: 'text' } as const
const authors = defineSeed({ slug: 'authors', label: 'Author', displayNameAlias: 'title', allowPublicRead: true, branches: [title] })
const staff = defineSeed({ slug: 'staff', label: 'Staff', displayNameAlias: 'title', branches: [title] })
const posts = defineSeed({
  slug: 'posts',
  label: 'Post',
  displayNameAlias: 'title',
  branches: [
    title,
    { id: 'br_02', alias: 'authors', label: 'Authors', type: 'relation', targetSeed: 'authors', multiple: true },
    { id: 'br_03', alias: 'editor', label: 'Editor', type: 'relation', targetSeed: 'staff' },
  ],
})
const getSeed = (slug: string): Seed | null => [authors, staff].find((seed) => seed.slug === slug) ?? null

async function repositoryWith(published: string[], drafts: string[] = []) {
  const repository = new StaticContentRepository([authors, staff])
  for (const id of published) await repository.create(authors, id, id, 'published', {})
  for (const id of drafts) await repository.create(authors, id, id, 'draft', {})
  return repository
}

describe('namesOnlyPublicTargets', () => {
  it('is true for published targets of a public-read Seed, however many there are', async () => {
    const ids = Array.from({ length: 200 }, (_, index) => `author-${index}`)
    const repository = await repositoryWith(ids)

    const result = await namesOnlyPublicTargets(posts, { authors: ids }, getSeed, repository)

    expect(result).toBe(true)
  })

  it('is false for a draft, an unknown id or a target Seed without allowPublicRead', async () => {
    const repository = await repositoryWith(['ada'], ['bob'])
    const cases = [{ authors: ['ada', 'bob'] }, { authors: ['nobody'] }, { editor: 'ada' }]

    const results = []
    for (const data of cases) results.push(await namesOnlyPublicTargets(posts, data, getSeed, repository))

    expect(results).toEqual([false, false, false])
  })

  it('is true when no relation is set', async () => {
    const repository = await repositoryWith([])

    const result = await namesOnlyPublicTargets(posts, { title: 'Draft', authors: [], editor: null }, getSeed, repository)

    expect(result).toBe(true)
  })
})
