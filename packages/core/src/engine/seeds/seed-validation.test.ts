// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { validateSeedDefinitions, isSeedSetValid } from './seed-validation.js'
import { planCreateSeed } from '../ddl/seed-ddl.js'
import type { Branch, Seed } from '../types.js'

function makeSeed(overrides: Partial<Seed> & { slug: string }): Seed {
  return {
    label: overrides.label ?? overrides.slug,
    displayNameAlias: 'title',
    branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }],
    ...overrides,
  }
}

// ── Clean pass ────────────────────────────────────────────────────────────────

describe('validateSeedDefinitions', () => {
  it('returns no issues for a valid seed set', () => {
    const seeds = [
      makeSeed({ slug: 'posts' }),
      makeSeed({ slug: 'pages', branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }] }),
    ]
    expect(validateSeedDefinitions(seeds)).toEqual([])
  })

  // ── Fatal 1: unknown relation target ────────────────────────────────────────

  it('fatal: unknown relation target', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'author', label: 'Author', type: 'relation', targetSeed: 'nonexistent' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal)
    expect(fatal.length).toBeGreaterThan(0)
    expect(fatal.some(i => i.slug === 'posts' && i.messages.some(m => m.includes('nonexistent')))).toBe(true)
  })

  it('fatal: relation branch without a targetSeed', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'author', label: 'Author', type: 'relation' },
        ],
      }),
    ]

    const fatal = validateSeedDefinitions(seeds).filter(i => i.fatal)

    expect(fatal.some(i => i.slug === 'posts' && i.messages.some(m => m.includes("'author'") && m.includes('targetSeed')))).toBe(true)
  })

  // ── Fatal 2: multi-relation SET NULL ────────────────────────────────────────

  it('fatal: multi-relation with SET NULL', () => {
    const seeds = [
      makeSeed({ slug: 'tags' }),
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'tags', label: 'Tags', type: 'relation', targetSeed: 'tags', multiple: true, onDelete: 'SET NULL' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.length).toBeGreaterThan(0)
    expect(fatal.some(i => i.messages.some(m => m.includes('SET NULL')))).toBe(true)
  })

  // ── Fatal 2b: required relation SET NULL ────────────────────────────────────

  it('fatal: required relation with an explicit SET NULL', () => {
    const seeds = [
      makeSeed({ slug: 'customers' }),
      makeSeed({
        slug: 'tickets',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'customer', label: 'Customer', type: 'relation', targetSeed: 'customers', requiredOnCreate: true, onDelete: 'SET NULL' },
        ],
      }),
    ]

    const fatal = validateSeedDefinitions(seeds).filter(i => i.fatal)

    expect(fatal).toEqual([
      { slug: 'tickets', fatal: true, messages: [expect.stringMatching(/'customer'.*required.*SET NULL.*RESTRICT.*CASCADE/)] },
    ])
  })

  it.each([
    { name: 'no rule', rule: {} },
    { name: 'RESTRICT', rule: { onDelete: 'RESTRICT' as const } },
    { name: 'CASCADE', rule: { onDelete: 'CASCADE' as const } },
  ])('accepts a required relation with $name', ({ rule }) => {
    const seeds = [
      makeSeed({ slug: 'customers' }),
      makeSeed({
        slug: 'tickets',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'customer', label: 'Customer', type: 'relation', targetSeed: 'customers', requiredOnCreate: true, ...rule },
        ],
      }),
    ]

    const fatal = validateSeedDefinitions(seeds).filter(i => i.fatal)

    expect(fatal).toEqual([])
  })

  // ── Fatal 3: junction name collision ────────────────────────────────────────

  it('fatal: junction table name collision', () => {
    const seeds = [
      makeSeed({ slug: 'tags' }),
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'tags', label: 'Tags', type: 'relation', targetSeed: 'tags', multiple: true },
          { id: 'br_03', alias: 'tags', label: 'Tags2', type: 'relation', targetSeed: 'tags', multiple: true },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal)
    expect(fatal.some(i => i.messages.some(m => m.toLowerCase().includes('collision') || m.toLowerCase().includes('duplicate')))).toBe(true)
  })

  // ── Fatal 4: dependency cycle ────────────────────────────────────────────────

  it('fatal: dependency cycle', () => {
    const seeds = [
      makeSeed({
        slug: 'a',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'b_ref', label: 'B', type: 'relation', targetSeed: 'b' },
        ],
      }),
      makeSeed({
        slug: 'b',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'a_ref', label: 'A', type: 'relation', targetSeed: 'a' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal)
    expect(fatal.length).toBe(2)
    expect(fatal.some(i => i.slug === 'a' && i.messages.some(m => m.toLowerCase().includes('cyclic')))).toBe(true)
    expect(fatal.some(i => i.slug === 'b' && i.messages.some(m => m.toLowerCase().includes('cyclic')))).toBe(true)
  })

  it('allows self-referencing relation without cyclic dependency issue (#392)', () => {
    const seeds = [
      makeSeed({
        slug: 'scratch_self',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'parent', label: 'Parent', type: 'relation', targetSeed: 'scratch_self' },
        ],
      }),
    ]
    expect(validateSeedDefinitions(seeds)).toEqual([])
  })

  it('does not falsely implicate downstream seeds in cyclic dependency (#393)', () => {
    // a ↔ b (cycle), c depends on b, d depends on c
    const seeds = [
      makeSeed({
        slug: 'a',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'b_ref', label: 'B', type: 'relation', targetSeed: 'b' },
        ],
      }),
      makeSeed({
        slug: 'b',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'a_ref', label: 'A', type: 'relation', targetSeed: 'a' },
        ],
      }),
      makeSeed({
        slug: 'c',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'b_ref', label: 'B', type: 'relation', targetSeed: 'b' },
        ],
      }),
      makeSeed({
        slug: 'd',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'c_ref', label: 'C', type: 'relation', targetSeed: 'c' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal)
    expect(fatal.length).toBe(2)
    expect(fatal.map(i => i.slug).sort()).toEqual(['a', 'b'])
  })

  // ── Fatal 5: invalid branch id ───────────────────────────────────────────────

  it('fatal: invalid branch id format', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [{ id: 'invalid-id', alias: 'title', label: 'Title', type: 'text' }],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.length).toBeGreaterThan(0)
    expect(fatal.some(i => i.messages.some(m => m.includes('invalid-id')))).toBe(true)
  })

  it('fatal: duplicate branch id within seed', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_01', alias: 'body', label: 'Body', type: 'text' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('br_01')))).toBe(true)
  })

  // ── Fatal 6: reserved alias ──────────────────────────────────────────────────

  it('fatal: reserved alias', () => {
    // 'this' is in AUTOMATION_RESERVED_WORDS
    const seeds = [
      makeSeed({
        slug: 'posts',
        displayNameAlias: 'title',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'this', label: 'This', type: 'text' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('reserved')))).toBe(true)
  })

  it('fatal: SQL reserved alias', () => {
    // 'order' is in SQL_RESERVED_WORDS
    const seeds = [
      makeSeed({
        slug: 'posts',
        displayNameAlias: 'title',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'order', label: 'Order', type: 'text' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('SQL reserved keyword')))).toBe(true)
  })

  it('fatal: system column alias collision', () => {
    // 'id', 'created_at', 'status', etc. are in SYSTEM_COLUMNS
    const seeds = [
      makeSeed({
        slug: 'posts',
        displayNameAlias: 'title',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'created_at', label: 'Created At', type: 'text' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('reserved system column')))).toBe(true)
  })

  // ── Fatal 5b: unsafe branch alias (SQL injection guard) ──────────────────────

  it.each([
    'title); DROP TABLE users;--',
    'a b',          // space
    'Title',        // uppercase
    '1col',         // leading digit
    '_hidden',      // leading underscore
    'col"name',     // quote
    '',             // empty
  ])('fatal: rejects unsafe branch alias %j', (badAlias) => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        displayNameAlias: 'title',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: badAlias, label: 'Evil', type: 'text' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('invalid')))).toBe(true)
  })

  it.each(['title', 'body_text', 'author2', 'x', 'publishedAt', 'coverImage'])(
    'accepts safe branch alias %j',
    (goodAlias) => {
      const seeds = [
        makeSeed({
          slug: 'posts',
          displayNameAlias: goodAlias,
          branches: [{ id: 'br_01', alias: goodAlias, label: 'Field', type: 'text' }],
        }),
      ]
      expect(isSeedSetValid(seeds)).toBe(true)
    },
  )

  // ── Fatal 10: repeater sub-field constraints ─────────────────────────────────

  it('fatal: repeater sub-field with disallowed type (relation/nested repeater)', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'items', label: 'Items', type: 'repeater',
            fields: [
              { id: 'br_04', alias: 'ref', label: 'Ref', type: 'relation', targetSeed: 'posts' },
              { id: 'br_05', alias: 'nested', label: 'Nested', type: 'repeater', fields: [] },
            ],
          },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes("disallowed type 'relation'")))).toBe(true)
    expect(fatal.some(i => i.messages.some(m => m.includes("disallowed type 'repeater'")))).toBe(true)
  })

  it.each(['group', 'repeater'] as const)('a %s with a file sub-field is valid', (type) => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'media', label: 'Media', type, fields: [
              { id: 'br_03', alias: 'thumb', label: 'Thumb', type: 'file' },
            ],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.filter(i => i.fatal)).toEqual([])
  })

  it.each(['group', 'repeater', 'relation'] as const)('a group with a %s sub-field is fatal', (subType) => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields: [
              { id: 'br_03', alias: 'inner', label: 'Inner', type: subType, targetSeed: 'posts', fields: [] },
            ],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes(`disallowed type '${subType}'`)))).toBe(true)
  })

  it.each([undefined, []] as const)('a group with fields %j is fatal', (fields) => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields: fields as never },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('a group needs at least one sub-field')))).toBe(true)
  })

  it('a repeater with empty fields stays valid', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'items', label: 'Items', type: 'repeater', fields: [] },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.filter(i => i.fatal)).toEqual([])
  })

  it('a group with a duplicate sub-field id is fatal', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields: [
              { id: 'br_03', alias: 'name', label: 'Name', type: 'text' },
              { id: 'br_03', alias: 'desc', label: 'Description', type: 'text' },
            ],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes("duplicate sub-field id 'br_03'")))).toBe(true)
  })

  it('a group with an invalid sub-field alias is fatal', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields: [
              { id: 'br_03', alias: 'Bad Alias', label: 'Name', type: 'text' },
            ],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes("sub-field alias 'Bad Alias' is invalid")))).toBe(true)
  })

  it('accepts localized text, richtext and json sub-fields inside a group', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields: [
              { id: 'br_03', alias: 'alt', label: 'Alt', type: 'text', localized: true },
              { id: 'br_04', alias: 'body', label: 'Body', type: 'richtext', localized: true },
              { id: 'br_05', alias: 'data', label: 'Data', type: 'json', localized: true },
            ],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.filter(i => i.fatal && i.slug === 'posts')).toEqual([])
  })

  it.each(['number', 'boolean', 'date', 'file', 'tags'] as const)('fatal: localized %s sub-field', (type) => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields: [{ id: 'br_03', alias: 'alt', label: 'Alt', type, localized: true }] },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    const messages = issues.filter(i => i.fatal && i.slug === 'posts').flatMap(i => i.messages)
    expect(messages).toContain(`branch 'cover': sub-field 'alt': localized is only supported on text, richtext and json sub-fields (got '${type}').`)
  })

  it.each([
    ['confidential', 'encrypted'],
    ['restricted', 'hashed'],
  ] as const)('fatal: %s container with a localized sub-field', (classification, stored) => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', policies: { classification }, fields: [
              { id: 'br_03', alias: 'alt', label: 'Alt', type: 'text', localized: true },
            ],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    const messages = issues.filter(i => i.fatal && i.slug === 'posts').flatMap(i => i.messages)
    expect(messages).toContain(`branch 'cover': localized sub-fields cannot be combined with '${classification}' classification (values are stored ${stored}).`)
  })

  it('accepts an internal container with a localized sub-field', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', policies: { classification: 'internal' }, fields: [
              { id: 'br_03', alias: 'alt', label: 'Alt', type: 'text', localized: true },
            ],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.filter(i => i.fatal && i.slug === 'posts')).toEqual([])
  })

  it('fatal: non-boolean localized on a sub-field', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields: [
              { id: 'br_03', alias: 'alt', label: 'Alt', type: 'text', localized: 'yes' as unknown as boolean },
            ],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    const messages = issues.filter(i => i.fatal && i.slug === 'posts').flatMap(i => i.messages)
    expect(messages).toContain("branch 'cover': sub-field 'alt': localized must be a boolean")
  })

  it('minItems on a group is a non-fatal warning', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', minItems: 1,
            fields: [{ id: 'br_03', alias: 'alt', label: 'Alt', type: 'text' }],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.some(i => i.fatal)).toBe(false)
    expect(issues.some(i => i.messages.some(m => m.includes('repeater-only')))).toBe(true)
  })

  it('fatal: repeater sub-field with invalid id format', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'items', label: 'Items', type: 'repeater',
            fields: [{ id: 'invalid-id', alias: 'name', label: 'Name', type: 'text' }],
          },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes("invalid id 'invalid-id'")))).toBe(true)
  })

  it('fatal: repeater sub-field with duplicate id', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'items', label: 'Items', type: 'repeater',
            fields: [
              { id: 'br_03', alias: 'name', label: 'Name', type: 'text' },
              { id: 'br_03', alias: 'desc', label: 'Description', type: 'text' },
            ],
          },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes("duplicate sub-field id 'br_03'")))).toBe(true)
  })

  it('fatal: repeater sub-field with invalid alias', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'items', label: 'Items', type: 'repeater',
            fields: [{ id: 'br_03', alias: 'Bad Alias', label: 'Name', type: 'text' }],
          },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes("sub-field alias 'Bad Alias' is invalid")))).toBe(true)
  })

  it('fatal: repeater sub-field with duplicate alias', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'items', label: 'Items', type: 'repeater',
            fields: [
              { id: 'br_03', alias: 'name', label: 'Name', type: 'text' },
              { id: 'br_04', alias: 'name', label: 'Name2', type: 'number' },
            ],
          },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes("duplicate sub-field alias 'name'")))).toBe(true)
  })

  it('valid repeater with well-formed sub-fields produces no fatal issues', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'items', label: 'Items', type: 'repeater',
            fields: [
              { id: 'br_03', alias: 'name', label: 'Name', type: 'text' },
              { id: 'br_04', alias: 'qty', label: 'Quantity', type: 'number' },
            ],
          },
        ],
      }),
    ]
    expect(isSeedSetValid(seeds)).toBe(true)
  })

  // ── Warning 7: duplicate slug ────────────────────────────────────────────────

  it('warning: duplicate slug', () => {
    const seeds = [makeSeed({ slug: 'posts' }), makeSeed({ slug: 'posts' })]
    const issues = validateSeedDefinitions(seeds)
    const warnings = issues.filter(i => !i.fatal)
    expect(warnings.some(i => i.messages.some(m => m.includes('duplicate slug')))).toBe(true)
  })

  // ── Fatal 8: duplicate branch alias ───────────────────────────────────────

  it('fatal: duplicate branch alias within seed', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'title', label: 'Title2', type: 'text' },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('duplicate branch alias')))).toBe(true)
  })

  // ── Warning 9: displayNameAlias not in branches ──────────────────────────────

  it('fatal: displayNameAlias not in branches', () => {
    const seeds = [makeSeed({ slug: 'posts', displayNameAlias: 'nonexistent' })]
    const issues = validateSeedDefinitions(seeds)
    const fatals = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatals.some(i => i.messages.some(m => m.includes('not found in branches')))).toBe(true)
  })

  it('fatal: displayNameAlias has invalid format (SQL Injection or illegal characters)', () => {
    const seeds = [makeSeed({ slug: 'posts', displayNameAlias: 'invalid-name; DROP TABLE posts;' })]
    const issues = validateSeedDefinitions(seeds)
    const fatals = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatals.some(i => i.messages.some(m => m.includes('displayNameAlias') && m.includes('invalid')))).toBe(true)
  })

  // ── Fatal 11 / Warning 10: repeater cardinality bounds ───────────────────────

  it('fatal: minItems is negative', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'items', label: 'Items', type: 'repeater', fields: [], minItems: -1 },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('minItems must be a non-negative integer')))).toBe(true)
  })

  it('fatal: maxItems is not an integer', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'items', label: 'Items', type: 'repeater', fields: [], maxItems: 1.5 },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('maxItems must be a non-negative integer')))).toBe(true)
  })

  it('fatal: minItems greater than maxItems', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'items', label: 'Items', type: 'repeater', fields: [], minItems: 2, maxItems: 1 },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('must be <= maxItems')))).toBe(true)
  })

  it('warning: minItems on a non-repeater branch is non-fatal', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text', minItems: 1 },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    const warnings = issues.filter(i => !i.fatal && i.slug === 'posts')
    expect(fatal).toEqual([])
    expect(warnings.some(i => i.messages.some(m => m.includes('repeater-only')))).toBe(true)
  })

  it('valid minItems: 1, maxItems: 1 on a repeater produces no issues', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02', alias: 'items', label: 'Items', type: 'repeater',
            fields: [{ id: 'br_03', alias: 'name', label: 'Name', type: 'text' }],
            minItems: 1, maxItems: 1,
          },
        ],
      }),
    ]
    expect(validateSeedDefinitions(seeds)).toEqual([])
  })

  // ── Fatal 13: retentionDays validation ─────────────────────────────────────

  it('fatal: rejects non-integer, negative or out-of-range retentionDays', () => {
    const invalidValues = [-1, 1.5, NaN, 36501]
    for (const val of invalidValues) {
      const seeds = [makeSeed({ slug: 'leads', retentionDays: val })]
      const issues = validateSeedDefinitions(seeds)
      const fatal = issues.filter(i => i.fatal && i.slug === 'leads')
      expect(fatal.length).toBeGreaterThan(0)
      expect(fatal[0].messages.some(m => m.includes('retentionDays must be an integer between 0 and'))).toBe(true)
    }
  })

  it('accepts retentionDays 0 (never purge) and 30', () => {
    for (const val of [0, 30]) {
      const seeds = [makeSeed({ slug: 'leads', retentionDays: val })]
      const issues = validateSeedDefinitions(seeds)
      expect(issues.filter(i => i.fatal)).toEqual([])
    }
  })

  // ── Fatal 14: publicEdit validation ─────────────────────────────────────────

  it('fatal: rejects non-boolean publicEdit on branch policies', () => {
    const invalidValues = ['yes', 1, null, {}, []]
    for (const val of invalidValues) {
      const seeds = [
        makeSeed({
          slug: 'leads',
          branches: [
            { id: 'br_01', alias: 'title', label: 'Title', type: 'text', policies: { publicEdit: val as any } },
          ],
        }),
      ]
      const issues = validateSeedDefinitions(seeds)
      const fatal = issues.filter(i => i.fatal && i.slug === 'leads')
      expect(fatal.length).toBeGreaterThan(0)
      expect(fatal[0].messages.some(m => m.includes('policies.publicEdit must be a boolean'))).toBe(true)
    }
  })

  it('accepts valid boolean publicEdit on branch policies', () => {
    const seeds = [
      makeSeed({
        slug: 'leads',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text', policies: { publicEdit: true } },
          { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { publicEdit: false } },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    expect(issues.filter(i => i.fatal)).toEqual([])
  })

  // ── Fatal: seed slug format ───────────────────────────────────────────────

  it('fatal: rejects invalid slug format', () => {
    const invalidSlugs = ['Test-Slug Con Spazi', 'has-hyphen', 'UpperCase', 'has space', '', '123_invalid!']
    for (const slug of invalidSlugs) {
      const seeds = [makeSeed({ slug })]
      const issues = validateSeedDefinitions(seeds)
      const fatal = issues.filter(i => i.fatal && i.slug === slug)
      expect(fatal.length).toBeGreaterThan(0)
      expect(fatal[0].messages.some(m => m.includes('slug') && m.includes('invalid'))).toBe(true)
    }
  })

  it('accepts valid slug format', () => {
    const validSlugs = ['posts', 'user_profile', 'item_123', 'a']
    for (const slug of validSlugs) {
      const seeds = [makeSeed({ slug })]
      const issues = validateSeedDefinitions(seeds)
      expect(issues.filter(i => i.fatal)).toEqual([])
    }
  })

  // ── Fatal 17: localization ──────────────────────────────────────────────────

  it('fatal: localized on a non-localizable type', () => {
    const targets = [makeSeed({ slug: 'targets' })]
    const cases: Array<{ type: string; targetSeed?: string }> = [
      { type: 'number' },
      { type: 'boolean' },
      { type: 'date' },
      { type: 'file' },
      { type: 'tags' },
      { type: 'relation', targetSeed: 'targets' },
      { type: 'repeater' },
    ]
    for (const { type, targetSeed } of cases) {
      const seeds = [
        ...targets,
        makeSeed({
          slug: 'posts',
          branches: [
            { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
            {
              id: 'br_02',
              alias: 'field',
              label: 'Field',
              type: type as Seed['branches'][number]['type'],
              localized: true,
              ...(targetSeed ? { targetSeed } : {}),
            },
          ],
        }),
      ]
      const issues = validateSeedDefinitions(seeds)
      const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
      expect(fatal.some(i => i.messages.some(m => m.includes('localized is only supported')))).toBe(true)
    }
  })

  it('fatal: localized on confidential, restricted and legacy privacy encrypt/hash storage', () => {
    const policiesCases = [
      { classification: 'confidential' as const },
      { classification: 'restricted' as const },
      { privacy: 'encrypt' as const },
      { privacy: 'hash' as const },
    ]
    for (const policies of policiesCases) {
      const seeds = [
        makeSeed({
          slug: 'posts',
          branches: [
            { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
            { id: 'br_02', alias: 'secret', label: 'Secret', type: 'text', localized: true, policies },
          ],
        }),
      ]
      const issues = validateSeedDefinitions(seeds)
      const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
      expect(fatal.some(i => i.messages.some(m => m.includes('localized cannot be combined')))).toBe(true)
    }
  })

  it('accepts localized text sub-fields in a repeater', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          {
            id: 'br_02',
            alias: 'items',
            label: 'Items',
            type: 'repeater',
            fields: [{ id: 'br_03', alias: 'name', label: 'Name', type: 'text', localized: true }],
          },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.filter(i => i.fatal && i.slug === 'posts')).toEqual([])
  })

  it('fatal: non-boolean localized', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text', localized: 'yes' as unknown as boolean },
        ],
      }),
    ]
    const issues = validateSeedDefinitions(seeds)
    const fatal = issues.filter(i => i.fatal && i.slug === 'posts')
    expect(fatal.some(i => i.messages.some(m => m.includes('localized must be a boolean')))).toBe(true)
  })

  it('accepts localized text, richtext and json with public or internal classification', () => {
    for (const classification of ['public', 'internal'] as const) {
      const seeds = [
        makeSeed({
          slug: 'posts',
          branches: [
            { id: 'br_01', alias: 'title', label: 'Title', type: 'text', localized: true, policies: { classification } },
            { id: 'br_02', alias: 'body', label: 'Body', type: 'richtext', localized: true, policies: { classification } },
            { id: 'br_03', alias: 'meta', label: 'Meta', type: 'json', localized: true, policies: { classification } },
          ],
        }),
      ]
      expect(validateSeedDefinitions(seeds)).toEqual([])
    }
  })

  // ── isSeedSetValid ────────────────────────────────────────────────────────────

  it('isSeedSetValid returns true for clean set', () => {
    expect(isSeedSetValid([makeSeed({ slug: 'posts' })])).toBe(true)
  })

  it('isSeedSetValid returns false when fatal issues present', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [{ id: 'bad', alias: 'title', label: 'T', type: 'text' }],
      }),
    ]
    expect(isSeedSetValid(seeds)).toBe(false)
  })

  // ── regression: same result for array vs single call ────────────────────────

  it('calling twice with the same seeds is idempotent', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'author', label: 'Author', type: 'relation', targetSeed: 'ghost' },
        ],
      }),
    ]
    const first = validateSeedDefinitions(seeds)
    const second = validateSeedDefinitions(seeds)
    expect(first).toEqual(second)
  })

  // ── Fatal 18: tags options ──────────────────────────────────────────────────

  it('fatal: options on a text branch names tags as the replacement', () => {
    const seeds = [
      makeSeed({
        slug: 'posts',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text', options: [{ value: 'a', color: '#64748b' }] },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    expect(issues).toHaveLength(1)
    expect(issues[0].fatal).toBe(true)
    expect(issues[0].messages[0]).toContain("Use type 'tags'")
  })

  it('reports fatal only for the seed with malformed options', () => {
    const seeds = [
      makeSeed({ slug: 'good' }),
      makeSeed({
        slug: 'bad',
        branches: [
          { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
          { id: 'br_02', alias: 'kind', label: 'Kind', type: 'tags', options: [] },
        ],
      }),
    ]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.map(issue => issue.slug)).toEqual(['bad'])
  })
})

describe('validateSeedDefinitions dashboard.icon', () => {
  it('warns, without blocking, when dashboard.icon is not a dashboard icon name', () => {
    const seeds = [makeSeed({ slug: 'trips', dashboard: { icon: 'ListChecks' } })]

    const issues = validateSeedDefinitions(seeds)

    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ slug: 'trips', fatal: false })
    expect(issues[0].messages[0]).toContain("'ListChecks'")
    expect(isSeedSetValid(seeds)).toBe(true)
  })

  it('names the closest valid icons in the warning', () => {
    const seeds = [makeSeed({ slug: 'fleet', dashboard: { icon: 'Cars' } })]

    const issues = validateSeedDefinitions(seeds)

    expect(issues[0].messages[0]).toContain('Closest: Car')
  })

  it('raises nothing for a registered icon, a seed without dashboard config, or an unset icon', () => {
    const seeds = [
      makeSeed({ slug: 'garage', dashboard: { icon: 'Warehouse' } }),
      makeSeed({ slug: 'plain' }),
      makeSeed({ slug: 'grouped', dashboard: { group: 'Ops' } }),
    ]

    expect(validateSeedDefinitions(seeds)).toEqual([])
  })

  it('does not treat inherited Object.prototype keys as valid icon names', () => {
    const seeds = [makeSeed({ slug: 'odd', dashboard: { icon: 'constructor' } })]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.map(issue => issue.slug)).toEqual(['odd'])
  })
})

describe('values the DDL writes as they are', () => {
  const target: Seed = {
    slug: 'authors',
    label: 'Authors',
    displayNameAlias: 'name',
    branches: [{ id: 'br_01', alias: 'name', label: 'Name', type: 'text' }],
  }

  const withRelation = (overrides: Record<string, unknown>): Seed => ({
    slug: 'posts',
    label: 'Posts',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_02', alias: 'author', label: 'Author', type: 'relation', targetSeed: 'authors', ...overrides },
    ],
  })

  it.each([
    ['an unknown onDelete', { onDelete: 'SET DEFAULT' }],
    ['an unknown onDelete on a multi-relation', { multiple: true, onDelete: 'SET DEFAULT' }],
    ['an unknown field type', { type: 'varchar' }],
    ['a targetSeed that is not a slug', { targetSeed: 'Not A Slug' }],
  ])('rejects %s as fatal, and the generators refuse it too', (_name, overrides) => {
    const seed = withRelation(overrides)

    const issues = validateSeedDefinitions([target, seed])

    expect(issues.some(i => i.fatal && i.slug === 'posts')).toBe(true)
    expect(() => planCreateSeed(seed)).toThrow()
  })

  it.each(['confidential', 'restricted'] as const)('rejects a single relation classified %s: its column holds an id', classification => {
    const seed = withRelation({ policies: { classification } })

    const issues = validateSeedDefinitions([target, seed])

    expect(issues.filter(i => i.fatal && i.slug === 'posts').flatMap(i => i.messages)).toEqual([
      expect.stringContaining(`branch 'author': a relation cannot be '${classification}'`),
    ])
  })

  it('accepts a classification that leaves the id of a relation in clear', () => {
    const seeds = [target, withRelation({ policies: { classification: 'internal' } })]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.filter(i => i.fatal)).toEqual([])
  })
})

describe('validateSeedDefinitions — names the DDL cannot use', () => {
  const searchable = (alias: string): Branch => ({ id: 'br_02', alias, label: alias, type: 'text' })
  const unsearched = (alias: string): Branch => ({ ...searchable(alias), policies: { search: false } })
  const number = (alias: string): Branch => ({ id: 'br_02', alias, label: alias, type: 'number' })
  const multiRelation = (alias: string): Branch => ({ id: 'br_02', alias, label: alias, type: 'relation', targetSeed: 'posts', multiple: true })
  const email: Branch = { id: 'br_03', alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential' } }

  const withBranches = (branches: Branch[], allowDrafts = false) =>
    makeSeed({ slug: 'posts', allowDrafts, branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }, ...branches] })

  const createTable = (seed: Seed) => {
    const db = new DatabaseSync(':memory:')
    for (const statement of planCreateSeed(seed)) db.exec(statement)
  }

  it.each<[string, Seed]>([
    ...['iD', 'sLUG', 'sTATUS', 'created_At', 'updated_At', 'deleted_At', 'tItle'].map((alias): [string, Seed] => [alias, withBranches([number(alias)])]),
    ...['rank', 'rowid', 'entry_id', 'fts_posts', 'rAnk'].map((alias): [string, Seed] => [`searchable ${alias}`, withBranches([searchable(alias)])]),
    ...['entry_id', 'live_snapshot_at', 'live_Snapshot_at'].map((alias): [string, Seed] => [`${alias} with drafts`, withBranches([number(alias)], true)]),
    ['email_bidx next to an encrypted email', withBranches([email, unsearched('email_bidx')])],
    ['email_BIDX next to an encrypted email', withBranches([email, unsearched('email_BIDX')])],
  ])('refuses %s, which SQLite refuses too', (_case, seed) => {
    const valid = isSeedSetValid([seed])

    expect(valid).toBe(false)
    expect(() => createTable(seed)).toThrow()
  })

  it.each<[string, Seed]>([
    ['rowid on a number, which would hide the number of the row', withBranches([number('rowid')])],
    ['a relation named like a blind index', withBranches([email, multiRelation('email_bidx')])],
  ])('refuses %s', (_case, seed) => {
    const valid = isSeedSetValid([seed])

    expect(valid).toBe(false)
  })

  it.each<[string, Seed]>([
    ['rank on a number', withBranches([number('rank')], true)],
    ['rank on a text without search', withBranches([unsearched('rank')])],
    ['entry_id without drafts or search', withBranches([number('entry_id')])],
    ['live_snapshot_at without drafts', withBranches([searchable('live_snapshot_at')])],
    ['email_bidx next to a plain email', withBranches([{ ...email, policies: {} }, searchable('email_bidx')])],
    ['slug_active', withBranches([searchable('slug_active')], true)],
  ])('accepts %s, which SQLite accepts too', (_case, seed) => {
    const valid = isSeedSetValid([seed])

    expect(valid).toBe(true)
    expect(() => createTable(seed)).not.toThrow()
  })

  it('reports an alias that is not a string without throwing', () => {
    const issues = validateSeedDefinitions([withBranches([{ id: 'br_02', label: 'x', type: 'text' } as unknown as Branch])])

    expect(issues.some(i => i.fatal && i.slug === 'posts')).toBe(true)
  })

  it('reports a table name two types need on both of them', () => {
    const seeds = [makeSeed({ slug: 'p', allowDrafts: true }), makeSeed({ slug: 'p_drafts' })]

    const issues = validateSeedDefinitions(seeds)

    expect(issues.filter(i => i.fatal).map(i => i.slug).sort()).toEqual(['p', 'p_drafts'])
  })
})
