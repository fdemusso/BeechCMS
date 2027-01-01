// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import { buildBackrefMap } from '../query/relations.js'
import type { Branch } from '../types.js'
import { effectiveDeleteRule, satisfiesDeleteRule } from './delete-rule.js'

const relation = (overrides: Partial<Branch> = {}): Branch => ({
  id: 'br_01',
  alias: 'customer',
  label: 'Customer',
  type: 'relation',
  targetSeed: 'customers',
  ...overrides,
})

describe('effectiveDeleteRule', () => {
  it.each([
    { name: 'optional single', branch: relation(), expected: 'SET NULL' },
    { name: 'required single', branch: relation({ requiredOnCreate: true }), expected: 'RESTRICT' },
    { name: 'required single declaring SET NULL', branch: relation({ requiredOnCreate: true, onDelete: 'SET NULL' }), expected: 'RESTRICT' },
    { name: 'required single declaring CASCADE', branch: relation({ requiredOnCreate: true, onDelete: 'CASCADE' }), expected: 'CASCADE' },
    { name: 'optional single declaring RESTRICT', branch: relation({ onDelete: 'RESTRICT' }), expected: 'RESTRICT' },
    { name: 'multiple', branch: relation({ multiple: true }), expected: 'CASCADE' },
    { name: 'required multiple', branch: relation({ multiple: true, requiredOnCreate: true }), expected: 'CASCADE' },
    { name: 'multiple declaring RESTRICT', branch: relation({ multiple: true, onDelete: 'RESTRICT' }), expected: 'RESTRICT' },
  ])('resolves $name to $expected', ({ branch, expected }) => {
    const rule = effectiveDeleteRule(branch)

    expect(rule).toBe(expected)
  })
})

describe('satisfiesDeleteRule', () => {
  it.each([
    { name: 'the same rule', branch: relation(), physical: 'SET NULL', expected: true },
    { name: 'SET NULL under a required relation', branch: relation({ requiredOnCreate: true }), physical: 'SET NULL', expected: true },
    { name: 'SET NULL under an optional RESTRICT', branch: relation({ onDelete: 'RESTRICT' }), physical: 'SET NULL', expected: false },
    { name: 'SET NULL under a required CASCADE', branch: relation({ requiredOnCreate: true, onDelete: 'CASCADE' }), physical: 'SET NULL', expected: false },
    { name: 'CASCADE under a required relation', branch: relation({ requiredOnCreate: true }), physical: 'CASCADE', expected: false },
  ])('answers $expected for $name', ({ branch, physical, expected }) => {
    const satisfied = satisfiesDeleteRule(branch, physical)

    expect(satisfied).toBe(expected)
  })
})

describe('buildBackrefMap', () => {
  it('marks a required relation without a rule as restricting', () => {
    const tickets = { slug: 'tickets', label: 'Tickets', displayNameAlias: 'id', branches: [relation({ requiredOnCreate: true })] }

    const sources = buildBackrefMap([tickets]).get('customers')

    expect(sources).toEqual([expect.objectContaining({ sourceSlug: 'tickets', restricts: true })])
  })
})
