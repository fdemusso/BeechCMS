// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { validateAndSanitizeSeedPayload } from './index.js'
import { DEFAULT_MAX_REPEATER_ITEMS, MAX_RELATION_IDS, MAX_VALIDATION_ISSUES } from './limits.js'
import { TAG_MAX_COUNT, TAG_RAW_MAX_COUNT } from '../seeds/tag-value.js'
import { SystemIdGenerator } from '../../common/id-generator.js'
import type { Branch, Seed } from '../types.js'

const ROW_FIELDS: Branch[] = [{ id: 'br_10', alias: 'label', label: 'Label', type: 'text' }]

function seedWith(branch: Partial<Branch> & Pick<Branch, 'type'>): Seed {
  return {
    slug: 'limits',
    label: 'Limit',
    labelPlural: 'Limits',
    displayNameAlias: 'f',
    branches: [{ id: 'br_01', alias: 'f', label: 'F', ...branch }],
  }
}

const rows = (count: number) => Array.from({ length: count }, () => ({ label: 'x' }))

describe('validateAndSanitizeSeedPayload — array bounds', () => {
  // Every item below is invalid: one issue in total proves none of them was validated on its own.
  it.each([
    ['repeater', seedWith({ type: 'repeater', fields: ROW_FIELDS }), DEFAULT_MAX_REPEATER_ITEMS, `array(max:${DEFAULT_MAX_REPEATER_ITEMS})`],
    ['repeater with maxItems', seedWith({ type: 'repeater', fields: ROW_FIELDS, maxItems: 2 }), 2, 'array(max:2)'],
    ['multiple relation', seedWith({ type: 'relation', multiple: true }), MAX_RELATION_IDS, `array(max:${MAX_RELATION_IDS})`],
    ['tags', seedWith({ type: 'tags' }), TAG_RAW_MAX_COUNT, `tags(max:${TAG_MAX_COUNT})`],
  ])('an over-long %s value yields a single issue for the whole array', (_name, seed, max, expected) => {
    const items = Array.from({ length: max + 1 }, () => 7)

    const result = validateAndSanitizeSeedPayload(seed, { f: items }, {
      idGenerator: SystemIdGenerator,
      requireAtLeastOneValidField: false,
    })

    expect(result.details).toHaveLength(1)
    expect(result.details[0]).toMatchObject({ field: 'f', expected })
  })

  it('a repeater value of exactly the default limit is accepted', () => {
    const seed = seedWith({ type: 'repeater', fields: ROW_FIELDS })

    const result = validateAndSanitizeSeedPayload(seed, { f: rows(DEFAULT_MAX_REPEATER_ITEMS) })

    expect(result.details).toEqual([])
    expect(result.data.f).toHaveLength(DEFAULT_MAX_REPEATER_ITEMS)
  })

  it('a declared maxItems above the default limit is honoured', () => {
    const count = DEFAULT_MAX_REPEATER_ITEMS + 1
    const seed = seedWith({ type: 'repeater', fields: ROW_FIELDS, maxItems: count })

    const result = validateAndSanitizeSeedPayload(seed, { f: rows(count) })

    expect(result.details).toEqual([])
    expect(result.data.f).toHaveLength(count)
  })

  it('a multiple relation value of exactly the limit is accepted', () => {
    const ids = Array.from({ length: MAX_RELATION_IDS }, () => SystemIdGenerator.uuid())
    const seed = seedWith({ type: 'relation', multiple: true })

    const result = validateAndSanitizeSeedPayload(seed, { f: ids }, { idGenerator: SystemIdGenerator })

    expect(result.details).toEqual([])
    expect(result.data.f).toHaveLength(MAX_RELATION_IDS)
  })
})

describe('validateAndSanitizeSeedPayload — issue bound', () => {
  const unknownKeys = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`k${i}`, 1]))

  it('unknown keys beyond the limit are neither listed nor returned as aliases', () => {
    const seed = seedWith({ type: 'text' })

    const result = validateAndSanitizeSeedPayload(seed, unknownKeys(10_000))

    expect(result.details).toHaveLength(MAX_VALIDATION_ISSUES)
    expect(result.unknownAliases).toHaveLength(MAX_VALIDATION_ISSUES)
  })

  // 150 000 issues are more than the runtime accepts as spread call arguments, so none may be spread.
  it('a value with far more invalid items than the limit returns the limit instead of throwing', () => {
    const count = 150_000
    const seed = seedWith({ type: 'repeater', fields: ROW_FIELDS, maxItems: count })
    const items = Array.from({ length: count }, () => 7)

    const result = validateAndSanitizeSeedPayload(seed, { f: items })

    expect(result.details).toHaveLength(MAX_VALIDATION_ISSUES)
  })

  it('a dangerous value is still flagged when its issue falls beyond the limit', () => {
    const seed = seedWith({ type: 'richtext' })
    const doc = { type: 'doc', content: [{ type: 'script' }] }

    const result = validateAndSanitizeSeedPayload(seed, { ...unknownKeys(MAX_VALIDATION_ISSUES), f: doc })

    expect(result.details).toHaveLength(MAX_VALIDATION_ISSUES)
    expect(result.dangerousFields).toEqual(['f'])
  })
})
