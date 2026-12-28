// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import type { Branch, Seed } from '../types.js'
import { needsPrivacyRepair, privacyDowngradeMessages } from './privacy-transitions.js'

const seedWith = (policies?: Branch['policies'], type: Branch['type'] = 'text'): Seed => ({
  slug: 'people', label: 'People', displayNameAlias: 'value',
  branches: [{ id: 'br_01', alias: 'value', label: 'Value', type, ...(policies ? { policies } : {}) }],
})

const plain = seedWith()
const encrypted = seedWith({ classification: 'confidential', filter: false })
const filterable = seedWith({ classification: 'confidential', filter: true })
const hashed = seedWith({ classification: 'restricted' })
const columns = new Set(['id', 'value'])

describe('needsPrivacyRepair', () => {
  it.each([
    ['plain to encrypted', plain, encrypted, true],
    ['plain to hashed', plain, hashed, true],
    ['encrypted to hashed', encrypted, hashed, true],
    ['encrypted to filterable', encrypted, filterable, true],
    ['filterable to encrypted', filterable, encrypted, false],
    ['unchanged', filterable, filterable, false],
    ['plain to plain', plain, seedWith({ classification: 'internal' }), false],
  ])('answers for %s', (_case, previous, next, expected) => {
    const needed = needsPrivacyRepair(previous, next, columns)

    expect(needed).toBe(expected)
  })

  it('ignores a field that has no column yet', () => {
    const needed = needsPrivacyRepair(plain, encrypted, new Set(['id']))

    expect(needed).toBe(false)
  })

  it('repairs a protected field that takes over a column no definition names', () => {
    const needed = needsPrivacyRepair({ ...plain, branches: [] }, encrypted, columns)

    expect(needed).toBe(true)
  })
})

describe('privacyDowngradeMessages', () => {
  it.each([
    ['hashed to encrypted', hashed, encrypted, 1],
    ['hashed to plain', hashed, plain, 1],
    ['encrypted to plain', encrypted, plain, 1],
    ['encrypted to hashed', encrypted, hashed, 0],
    ['plain to encrypted', plain, encrypted, 0],
  ])('refuses the right changes: %s', (_case, previous, next, count) => {
    const messages = privacyDowngradeMessages(previous, next)

    expect(messages).toHaveLength(count)
  })

  it('leaves a relation field free to drop a classification that sealed nothing', () => {
    const messages = privacyDowngradeMessages(seedWith({ classification: 'confidential' }, 'relation'), seedWith(undefined, 'relation'))

    expect(messages).toEqual([])
  })
})
