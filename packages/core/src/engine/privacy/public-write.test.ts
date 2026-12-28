// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import type { Branch } from '../types.js'
import { isPublicAddWritable, isPublicEditWritable } from './policies.js'

const branch = (policies: Branch['policies']): Branch =>
  ({ id: 'br_01', alias: 'x', label: 'X', type: 'text', policies })

describe('isPublicAddWritable', () => {
  it('follows the public flag first and the classification second', () => {
    const cases: { policies: Branch['policies']; writable: boolean }[] = [
      { policies: undefined, writable: true },
      { policies: { classification: 'confidential' }, writable: true },
      { policies: { classification: 'internal' }, writable: false },
      { policies: { classification: 'restricted' }, writable: false },
      { policies: { classification: 'internal', public: true }, writable: true },
      { policies: { classification: 'public', public: false }, writable: false },
    ]

    const results = cases.map(({ policies }) => isPublicAddWritable(branch(policies)))

    expect(results).toEqual(cases.map(({ writable }) => writable))
  })

  it('a public flag that is not a boolean is ignored, so the classification decides', () => {
    // Seed validation does not type-check the flag, so these reach the predicate from a stored definition.
    const cases: { policies: Record<string, unknown>; writable: boolean }[] = [
      { policies: { classification: 'restricted', public: 'false' }, writable: false },
      { policies: { classification: 'internal', public: 1 }, writable: false },
      { policies: { public: null }, writable: true },
    ]

    const results = cases.map(({ policies }) => isPublicAddWritable(branch(policies as Branch['policies'])))

    expect(results).toEqual(cases.map(({ writable }) => writable))
  })
})

describe('isPublicEditWritable', () => {
  it('refuses internal and restricted always, and confidential unless publicEdit is true', () => {
    const cases: { policies: Branch['policies']; writable: boolean }[] = [
      { policies: undefined, writable: true },
      { policies: { publicEdit: false }, writable: false },
      { policies: { classification: 'internal', publicEdit: true }, writable: false },
      { policies: { classification: 'restricted', publicEdit: true }, writable: false },
      { policies: { classification: 'confidential' }, writable: false },
      { policies: { classification: 'confidential', publicEdit: true }, writable: true },
    ]

    const results = cases.map(({ policies }) => isPublicEditWritable(branch(policies)))

    expect(results).toEqual(cases.map(({ writable }) => writable))
  })
})
