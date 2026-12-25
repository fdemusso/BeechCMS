// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { isCompositeBranch, isGroupValueEmpty } from './composite-branch.js'
import type { Branch } from '../types.js'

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
