// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { isCompositeBranch, isGroupValueEmpty } from './composite-branch.js'
import { validateAndSanitizeSeedPayload } from './index.js'
import type { Branch, Seed } from '../types.js'

const FIELDS: Branch[] = [
  { id: 'br_a', alias: 'image', label: 'Image', type: 'file' },
  { id: 'br_b', alias: 'alt', label: 'Alt', type: 'text' },
  { id: 'br_c', alias: 'wide', label: 'Wide', type: 'boolean' },
]

describe('isGroupValueEmpty', () => {
  it.each([null, undefined, ''])('is true for %j', (value) => {
    const result = isGroupValueEmpty(value, FIELDS)

    expect(result).toBe(true)
  })

  it('is true for an object with no declared sub-field filled', () => {
    const result = isGroupValueEmpty({}, FIELDS)

    expect(result).toBe(true)
  })

  it('is true when sub-fields are whitespace-only strings and a false boolean', () => {
    const result = isGroupValueEmpty({ image: '', alt: '   ', wide: false }, FIELDS)

    expect(result).toBe(true)
  })

  it('is false when a single declared sub-field has a value', () => {
    const result = isGroupValueEmpty({ alt: 'A cat' }, FIELDS)

    expect(result).toBe(false)
  })

  it('is false when the boolean sub-field is true', () => {
    const result = isGroupValueEmpty({ wide: true }, FIELDS)

    expect(result).toBe(false)
  })

  it('ignores undeclared keys', () => {
    const result = isGroupValueEmpty({ legacy: 'old value' }, FIELDS)

    expect(result).toBe(true)
  })

  it.each([[[{ alt: 'A' }]], [42], ['text'], [true]])('is false for the non-object value %j so the schema can reject its type', (value) => {
    const result = isGroupValueEmpty(value, FIELDS)

    expect(result).toBe(false)
  })
})

describe('isGroupValueEmpty — localized sub-fields', () => {
  const localizedFields: Branch[] = [
    { id: 'br_a', alias: 'image', label: 'Image', type: 'file' },
    { id: 'br_b', alias: 'alt', label: 'Alt', type: 'text', localized: true },
  ]

  it('is true when the localized sub-field holds only empty translations', () => {
    const result = isGroupValueEmpty({ image: '', alt: { it: null, en: '  ' } }, localizedFields)

    expect(result).toBe(true)
  })

  it('is false when a single translation has a value', () => {
    const result = isGroupValueEmpty({ alt: { it: null, en: 'Shoe' } }, localizedFields)

    expect(result).toBe(false)
  })
})

describe('isCompositeBranch', () => {
  it.each([
    ['repeater', true],
    ['group', true],
    ['json', false],
    ['file', false],
  ] as const)('is %s → %s', (type, expected) => {
    const result = isCompositeBranch({ type })

    expect(result).toBe(expected)
  })
})

describe('validateAndSanitizeSeedPayload — group keys', () => {
  const seed: Seed = {
    slug: 'group_keys',
    label: 'Page',
    labelPlural: 'Pages',
    displayNameAlias: 'g',
    branches: [{
      id: 'br_01', alias: 'g', label: 'G', type: 'group',
      fields: [{ id: 'br_10', alias: 'title', label: 'Title', type: 'text', localized: true }],
    }],
  }
  const update = { operation: 'update', allowNull: true, requireAtLeastOneValidField: false } as const

  // An unrecognised-only object used to count as an empty group, and the write cleared the stored value.
  it.each([
    ['a create', {}],
    ['an update', update],
    ['a partial localized update', { ...update, localeConfig: { locales: ['en', 'it'], defaultLocale: 'en' } }],
  ])('%s with only unrecognised group keys is rejected', (_name, options) => {
    const result = validateAndSanitizeSeedPayload(seed, { g: { titel: 'hello' } }, options)

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'g', expected: 'group(keys:title)' }))
    expect(result.data).not.toHaveProperty('g')
  })

  it.each([{}, null])('an update with %j still clears the group', (value) => {
    const result = validateAndSanitizeSeedPayload(seed, { g: value }, update)

    expect(result.details).toEqual([])
    expect(result.data.g).toBeNull()
  })
})

describe('isGroupValueEmpty — boolean-only group', () => {
  const booleans: Branch[] = [{ id: 'br_a', alias: 'visible', label: 'Visible', type: 'boolean' }]

  it('is false for an explicit false, which is the only information such a group can carry', () => {
    const result = isGroupValueEmpty({ visible: false }, booleans)

    expect(result).toBe(false)
  })
})
