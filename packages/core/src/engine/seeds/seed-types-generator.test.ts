// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import type { Seed, Branch } from '../types.js'
import { pascalCase, tsTypeForBranch, interfaceForSeed, generateSeedTypes } from './seed-types-generator.js'

describe('pascalCase', () => {
  it('converts kebab-case', () => expect(pascalCase('blog-posts')).toBe('BlogPosts'))
  it('converts snake_case', () => expect(pascalCase('my_seed')).toBe('MySeed'))
  it('preserves single word', () => expect(pascalCase('articles')).toBe('Articles'))
})

const b = (overrides: Partial<Branch>): Branch =>
  ({ alias: 'x', label: 'X', type: 'text', ...overrides } as Branch)

describe('tsTypeForBranch — type mapping matrix', () => {
  it('text → string', () => expect(tsTypeForBranch(b({ type: 'text' }))).toBe('string'))
  it('richtext → string', () => expect(tsTypeForBranch(b({ type: 'richtext' }))).toBe('string'))
  it('number → number', () => expect(tsTypeForBranch(b({ type: 'number' }))).toBe('number'))
  it('boolean → boolean', () => expect(tsTypeForBranch(b({ type: 'boolean' }))).toBe('boolean'))
  it('date → number', () => expect(tsTypeForBranch(b({ type: 'date' }))).toBe('number'))
  it('json → unknown', () => expect(tsTypeForBranch(b({ type: 'json' }))).toBe('unknown'))
  it('tags → string[]', () => expect(tsTypeForBranch(b({ type: 'tags' }))).toBe('string[]'))
  it('relation singular → string', () => expect(tsTypeForBranch(b({ type: 'relation' }))).toBe('string'))
  it('relation multiple → string[]', () => expect(tsTypeForBranch(b({ type: 'relation', multiple: true }))).toBe('string[]'))
  it('file singular → string', () => expect(tsTypeForBranch(b({ type: 'file' }))).toBe('string'))
  it('file multiple → string[]', () => expect(tsTypeForBranch(b({ type: 'file', multiple: true }))).toBe('string[]'))

  it('tags with options → array of literal union', () => {
    expect(tsTypeForBranch(b({ type: 'tags', options: [{ value: 'x', color: '#64748b' }, { value: 'y', color: '#ef4444' }] }))).toBe("('x' | 'y')[]")
  })
  it('single-choice tags with options → same array of literal union as multiple', () => {
    const options = [{ value: 'x', color: '#64748b' }, { value: 'y', color: '#ef4444' }]

    expect(tsTypeForBranch(b({ type: 'tags', multiple: false, options }))).toBe(tsTypeForBranch(b({ type: 'tags', options })))
  })

  it('repeater → inline Array<{}>', () => {
    const branch = b({
      type: 'repeater',
      fields: [
        b({ alias: 'name', type: 'text', requiredOnCreate: true }),
        b({ alias: 'count', type: 'number' }),
      ],
    })
    expect(tsTypeForBranch(branch)).toBe("Array<{ _id?: string; name: string; count?: number }>")
  })

  it('repeater with a file sub-field → Array<{ image: string; … }>', () => {
    const branch = b({
      type: 'repeater',
      fields: [
        b({ alias: 'image', type: 'file', requiredOnCreate: true }),
        b({ alias: 'alt', type: 'text' }),
      ],
    })

    expect(tsTypeForBranch(branch)).toBe("Array<{ _id?: string; image: string; alt?: string }>")
  })

  it('group → an object type with per-sub-field optionality, not an Array', () => {
    const branch = b({
      type: 'group',
      fields: [
        b({ alias: 'image', type: 'file', requiredOnCreate: true }),
        b({ alias: 'alt', type: 'text', requiredOnCreate: true }),
        b({ alias: 'caption', type: 'text' }),
      ],
    })

    expect(tsTypeForBranch(branch)).toBe("{ image: string; alt: string; caption?: string }")
  })
})

describe('interfaceForSeed', () => {
  const seed: Seed = {
    slug: 'articles',
    label: 'Articles',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
      { id: 'br_02', alias: 'body', label: 'Body', type: 'richtext' },
    ],
  }

  it('emits export interface with PascalCase name', () => {
    expect(interfaceForSeed(seed)).toContain('export interface Articles {')
  })

  it('includes system fields', () => {
    const out = interfaceForSeed(seed)
    expect(out).toContain('id: string')
    expect(out).toContain("status: 'draft' | 'review' | 'published' | 'archived'")
    expect(out).toContain('created_at: number')
    expect(out).toContain('updated_at: number')
  })

  it('required branch has no ?', () => expect(interfaceForSeed(seed)).toContain('  title: string'))
  it('optional branch has ?', () => expect(interfaceForSeed(seed)).toContain('  body?: string'))
})

describe('generateSeedTypes', () => {
  const seeds: Seed[] = [
    { slug: 'zoo', label: 'Zoo', displayNameAlias: 'name', branches: [] },
    { slug: 'animals', label: 'Animals', displayNameAlias: 'name', branches: [] },
  ]

  it('sorts by slug for stable output', () => {
    const out = generateSeedTypes(seeds)
    expect(out.indexOf('Animals')).toBeLessThan(out.indexOf('Zoo'))
  })

  it('starts with the auto-generated banner', () => {
    expect(generateSeedTypes(seeds)).toContain('generato automaticamente')
  })

  it('emits BeechDatabase and SeedRegistryTypes alias', () => {
    const out = generateSeedTypes(seeds)
    expect(out).toContain('export interface BeechDatabase {')
    expect(out).toContain('  animals: Animals')
    expect(out).toContain('  zoo: Zoo')
    expect(out).toContain('export type SeedRegistryTypes = BeechDatabase')
  })

  it('is deterministic — same input same output', () => {
    expect(generateSeedTypes(seeds)).toBe(generateSeedTypes([...seeds].reverse()))
  })

  it('embeds the fingerprint as an exported constant when one is given', () => {
    const out = generateSeedTypes(seeds, { fingerprint: 'v1:0123456789abcdef0123456789abcdef' })

    expect(out).toContain("export const SCHEMA_FINGERPRINT = 'v1:0123456789abcdef0123456789abcdef'")
  })

  it('emits no fingerprint constant when the option is omitted, keeping legacy output identical', () => {
    const withoutOption = generateSeedTypes(seeds)
    const withEmptyOptions = generateSeedTypes(seeds, {})

    expect(withoutOption).toBe(withEmptyOptions)
    expect(withoutOption).not.toContain('SCHEMA_FINGERPRINT')
  })

  it('refuses a fingerprint that is not the v{n}:{32 hex} form', () => {
    expect(() => generateSeedTypes(seeds, { fingerprint: "x'; drop" })).toThrow()
  })
})

