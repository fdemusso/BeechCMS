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
  it('richtext → TipTap document or legacy string', () => expect(tsTypeForBranch(b({ type: 'richtext' }))).toBe('Beech_RichText | string'))
  it('number → number', () => expect(tsTypeForBranch(b({ type: 'number' }))).toBe('number'))
  it('boolean → boolean', () => expect(tsTypeForBranch(b({ type: 'boolean' }))).toBe('boolean'))
  it('date → string', () => expect(tsTypeForBranch(b({ type: 'date' }))).toBe('string'))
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
    expect(tsTypeForBranch(branch)).toBe("Array<{ _id: string; name?: string | null; count?: number | null }>")
  })

  it('repeater with a file sub-field → Array<{ image: string; … }>', () => {
    const branch = b({
      type: 'repeater',
      fields: [
        b({ alias: 'image', type: 'file', requiredOnCreate: true }),
        b({ alias: 'alt', type: 'text' }),
      ],
    })

    expect(tsTypeForBranch(branch)).toBe("Array<{ _id: string; image?: string | null; alt?: string | null }>")
  })

  it('group → an object type with per-sub-field optionality, not an Array', () => {
    const branch = b({
      type: 'group',
      fields: [
        b({ alias: 'image', type: 'file', requiredOnCreate: true, requiredOnUpdate: true }),
        b({ alias: 'alt', type: 'text', requiredOnCreate: true }),
        b({ alias: 'caption', type: 'text' }),
      ],
    })

    expect(tsTypeForBranch(branch)).toBe("{ image: string; alt?: string | null; caption?: string | null }")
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
    expect(out).toContain("status: 'draft' | 'review' | 'published'\n")
    expect(out).toContain('created_at: number')
    expect(out).toContain('updated_at: number')
  })

  it('required branch has no ?', () => expect(interfaceForSeed(seed)).toContain('  title: string'))
  it('optional branch reads as nullable, without ?', () => expect(interfaceForSeed(seed)).toContain('  body: Beech_RichText | string | null'))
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
    expect(generateSeedTypes(seeds)).toContain('This file is generated by `beech types generate`')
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

/** The text of one emitted interface, so an assertion cannot match its siblings. */
const declaration = (out: string, name: string): string => {
  const start = out.indexOf(`export interface ${name} {`)
  return out.slice(start, out.indexOf('\n}\n', start))
}

const seedWith = (branches: Partial<Branch>[], overrides: Partial<Seed> = {}): Seed => ({
  slug: 'posts',
  label: 'Posts',
  displayNameAlias: 'title',
  branches: branches.map((branch, index) => b({ id: `br_${index}`, ...branch })),
  ...overrides,
})

describe('generated read rows', () => {
  it('a masked branch reads string | null and a branch hidden from the public is an optional key', () => {
    const seed = seedWith([
      { alias: 'phone', type: 'number', requiredOnCreate: true, policies: { visibility: 'masked' } },
      { alias: 'notes', type: 'text', policies: { classification: 'internal' } },
    ])

    const row = declaration(interfaceForSeed(seed), 'Posts')

    expect(row).toContain('  phone: string | null\n')
    expect(row).toContain('  notes?: string | null\n')
  })

  it('repeater and multiple relation never read null, and an optional asset list does', () => {
    const seed = seedWith([
      { alias: 'rows', type: 'repeater', fields: [] },
      { alias: 'links', type: 'relation', multiple: true },
      { alias: 'gallery', type: 'file', format: 'asset-list' },
    ])

    const row = declaration(interfaceForSeed(seed), 'Posts')

    expect(row).toContain('  rows: Array<{ _id: string }>\n')
    expect(row).toContain('  links: string[]\n')
    expect(row).toContain('  gallery: string[] | null\n')
  })
})

describe('generated input types', () => {
  it('create requires a requiredOnCreate branch without default and leaves one with default optional', () => {
    const seed = seedWith([
      { alias: 'title', requiredOnCreate: true },
      { alias: 'kind', requiredOnCreate: true, default: 'note' },
    ])

    const create = declaration(interfaceForSeed(seed), 'Posts_Create')

    expect(create).toContain('  title: string\n')
    expect(create).toContain('  kind?: string')
  })

  it('create omits internal and public: false branches, and update also omits confidential ones', () => {
    const seed = seedWith([
      { alias: 'score', policies: { classification: 'internal' } },
      { alias: 'flag', policies: { public: false } },
      { alias: 'email', policies: { classification: 'confidential', public: true } },
      { alias: 'secret', policies: { classification: 'confidential' } },
    ])

    const out = interfaceForSeed(seed)

    const create = declaration(out, 'Posts_Create')
    const update = declaration(out, 'Posts_Update')
    expect(create).not.toMatch(/score|flag/)
    expect(create).toContain('secret?: string')
    expect(update).not.toMatch(/score|flag|email|secret/)
  })

  it('update requires requiredOnUpdate branches', () => {
    const seed = seedWith([
      { alias: 'title', requiredOnUpdate: true },
      { alias: 'subtitle', requiredOnCreate: true },
    ])

    const update = declaration(interfaceForSeed(seed), 'Posts_Update')

    expect(update).toContain('  title: string\n')
    expect(update).toContain('  subtitle?: string')
  })

  it('update leaves a masked, hidden or restricted requiredOnUpdate branch optional, without accepting null', () => {
    const seed = seedWith([
      { alias: 'masked', requiredOnUpdate: true, policies: { visibility: 'masked' } },
      { alias: 'hidden', requiredOnUpdate: true, policies: { visibility: 'hidden' } },
    ])

    const update = declaration(interfaceForSeed(seed), 'Posts_Update')

    expect(update).toContain('  masked?: string\n')
    expect(`${update}\n`).toContain('  hidden?: string\n')
  })

  it.each([
    ['an optional branch', {}, '  field?: string | null\n'],
    ['a requiredOnCreate branch', { requiredOnCreate: true }, '  field?: string\n'],
    ['a requiredOnUpdate branch', { requiredOnUpdate: true }, '  field: string\n'],
    ['a repeater', { type: 'repeater', fields: [] }, '  field?: Array<{ _id?: string }>\n'],
    ['a multiple relation', { type: 'relation', multiple: true }, '  field?: string[]\n'],
  ] satisfies [string, Partial<Branch>, string][])('update input accepts null only on a clearable field: %s', (_, branch, expected) => {
    const seed = seedWith([{ alias: 'field', ...branch }])

    const update = declaration(interfaceForSeed(seed), 'Posts_Update')

    expect(`${update}\n`).toContain(expected)
  })

  it('a nested update sub-field accepts null unless requiredOnUpdate, and a nested create sub-field never does', () => {
    const seed = seedWith([{
      alias: 'box',
      type: 'group',
      fields: [b({ alias: 'kept', requiredOnUpdate: true }), b({ alias: 'free', requiredOnCreate: true })],
    }])

    const out = interfaceForSeed(seed)

    expect(declaration(out, 'Posts_Update')).toContain('box?: { kept: string; free?: string | null } | null')
    expect(declaration(out, 'Posts_Create')).toContain('box?: { kept?: string; free: string }')
  })

  it('a localized branch accepts a dictionary in input and reads as a plain value', () => {
    const seed = seedWith([{ alias: 'title', localized: true, requiredOnCreate: true }])

    const out = interfaceForSeed(seed)

    expect(declaration(out, 'Posts')).toContain('  title: string\n')
    expect(declaration(out, 'Posts_Create')).toContain('  title: Beech_Localized<string>')
    expect(declaration(out, 'Posts_Update')).toContain('  title?: Beech_Localized<string>')
  })
})

describe('generated relations and system seeds', () => {
  it('_includes lists only public relations to publicly readable seeds, and is Record<never, never> without any', () => {
    const posts = seedWith([
      { alias: 'author', type: 'relation', targetSeed: 'team' },
      { alias: 'editors', type: 'relation', multiple: true, targetSeed: 'team' },
      { alias: 'reviewer', type: 'relation', targetSeed: 'team', policies: { public: false } },
      { alias: 'draft_of', type: 'relation', targetSeed: 'private_notes' },
    ])
    const team = seedWith([], { slug: 'team', allowPublicRead: true })
    const notes = seedWith([], { slug: 'private_notes' })

    const out = generateSeedTypes([posts, team, notes])

    expect(declaration(out, 'Posts')).toContain('  _includes?: { author?: Team | null; editors?: Team[] }\n')
    expect(declaration(out, 'Team')).toContain('  _includes?: Record<never, never>\n')
  })

  it('system seeds appear neither as interfaces nor in BeechDatabase', () => {
    const jobs = seedWith([], { slug: 'import_jobs' })

    const out = generateSeedTypes([jobs, seedWith([])])

    expect(out).not.toMatch(/ImportJobs|import_jobs/)
  })
})
