// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { createTolerantSeedRegistry, defineSeed } from '@beechcms/core'
import type { ISeedRegistry, Seed } from '@beechcms/core'
import { publicReadScopes } from './revision-scopes'

const name = { id: 'br_01', alias: 'name', label: 'Name', type: 'text' } as const

function seed(slug: string, relations: Array<{ alias: string; target: string; multiple?: boolean }> = []): Seed {
  return defineSeed({
    slug,
    label: slug,
    displayNameAlias: 'name',
    branches: [
      name,
      ...relations.map((relation, index) => ({
        id: `br_${String(index + 2).padStart(2, '0')}`,
        alias: relation.alias,
        label: relation.alias,
        type: 'relation' as const,
        targetSeed: relation.target,
        ...(relation.multiple ? { multiple: true } : {}),
      })),
    ],
  })
}

function registryOf(seeds: Seed[]): ISeedRegistry {
  return createTolerantSeedRegistry(seeds).registry
}

describe('publicReadScopes', () => {
  it('a seed with no relation depends on itself alone', () => {
    const authors = seed('authors')

    const scopes = publicReadScopes(authors, registryOf([authors, seed('notes')]))

    expect(scopes).toEqual(['seed:authors'])
  })

  it('follows relations transitively, so a nested include cannot go stale', () => {
    const companies = seed('companies')
    const people = seed('people', [{ alias: 'employer', target: 'companies' }])
    const posts = seed('posts', [{ alias: 'author', target: 'people' }])

    const scopes = publicReadScopes(posts, registryOf([companies, people, posts, seed('notes')]))

    expect(scopes).toEqual(['seed:companies', 'seed:people', 'seed:posts'])
  })

  it('terminates on a self relation and on a cycle', () => {
    const a = seed('a', [{ alias: 'b', target: 'b' }, { alias: 'self', target: 'a', multiple: true }])
    const b = seed('b', [{ alias: 'a', target: 'a' }])

    const scopes = publicReadScopes(a, registryOf([a, b]))

    expect(scopes).toEqual(['seed:a', 'seed:b'])
  })

  it('leaves out a seed that no relation reaches', () => {
    const posts = seed('posts')

    const scopes = publicReadScopes(posts, registryOf([posts, seed('notes')]))

    expect(scopes).not.toContain('seed:notes')
  })

  it('adds the site settings only when some seed is localized', () => {
    const authors = seed('authors')
    const pages = defineSeed({ slug: 'pages', label: 'Pages', displayNameAlias: 'name', branches: [{ ...name, localized: true }] })

    const scopes = publicReadScopes(authors, registryOf([authors, pages]))

    expect(scopes).toEqual(['seed:authors', 'site-settings'])
  })

  it('returns the same array for the same seed and registry', () => {
    const authors = seed('authors')
    const registry = registryOf([authors])

    expect(publicReadScopes(authors, registry)).toBe(publicReadScopes(authors, registry))
  })
})
