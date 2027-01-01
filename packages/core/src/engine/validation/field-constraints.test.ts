// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { validateAndSanitizeSeedPayload } from './index.js'
import { fieldConstraintIssues } from '../seeds/field-constraint-rules.js'
import { generateDropColumn, generateRenameColumn } from '../ddl/ddl.js'
import { planExtendSeed } from '../ddl/seed-ddl.js'
import { createdState } from '../ddl/test-support/sqlite-state.js'
import type { Branch, Seed } from '../types.js'

function seedOf(...branches: Branch[]): Seed {
  return { slug: 'parts', label: 'Parts', displayNameAlias: 'name', branches: [{ id: 'br_name', alias: 'name', label: 'Name', type: 'text' }, ...branches] }
}

const sku: Branch = { id: 'br_sku', alias: 'sku', label: 'SKU', type: 'text', policies: { unique: true } }

describe('fieldConstraintIssues', () => {
  it('accepts every supported setting and rejects each unsupported one naming its field', () => {
    const cases: Array<[Omit<Branch, 'id' | 'label' | 'alias'>, boolean]> = [
      [{ type: 'number', policies: { unique: true } }, true],
      [{ type: 'number', default: 3 }, true],
      [{ type: 'tags', default: ['a'] }, true],
      [{ type: 'text', textOptions: { pattern: '[a-z]+', minLength: 1, maxLength: 4 } }, true],
      [{ type: 'boolean', policies: { unique: true } }, false],
      [{ type: 'text', localized: true, policies: { unique: true } }, false],
      [{ type: 'text', policies: { unique: true, classification: 'confidential', filter: false } }, false],
      [{ type: 'text', policies: { unique: true }, default: 'x' }, false],
      [{ type: 'number', default: 'three' }, false],
      [{ type: 'text', default: '' }, false],
      [{ type: 'text', default: 'ABC', textOptions: { pattern: '[a-z]+' } }, false],
      [{ type: 'number', textOptions: { minLength: 1 } }, false],
      [{ type: 'text', textOptions: { minLength: 5, maxLength: 1 } }, false],
      [{ type: 'text', textOptions: { pattern: 'a)(b' } }, false],
    ]

    for (const [settings, isValid] of cases) {
      const issues = fieldConstraintIssues(seedOf({ id: 'br_x', alias: 'x', label: 'X', ...settings }))

      expect(issues.length === 0, JSON.stringify(settings)).toBe(isValid)
      for (const issue of issues) expect(issue).toContain("'x'")
    }
  })
})

describe('validateAndSanitizeSeedPayload with field constraints', () => {
  const state: Branch = { id: 'br_state', alias: 'state', label: 'State', type: 'text', default: 'new' }

  it('fills an absent field only when defaults are requested', () => {
    const seed = seedOf(state)

    const created = validateAndSanitizeSeedPayload(seed, { name: 'a' }, { applyDefaults: true })
    const checked = validateAndSanitizeSeedPayload(seed, { name: 'a' })

    expect(created.data).toEqual({ name: 'a', state: 'new' })
    expect(checked.data).toEqual({ name: 'a' })
  })

  it('a payload that sends nothing stays invalid even though a default exists', () => {
    const result = validateAndSanitizeSeedPayload(seedOf(state), {}, { applyDefaults: true })

    expect(result.details.map((d) => d.expected)).toContain('at-least-one-valid-field')
  })

  it('a pattern matches the whole value, skips the empty string and caps the length', () => {
    const seed = seedOf({ id: 'br_code', alias: 'code', label: 'Code', type: 'text', textOptions: { pattern: 'a+' } })
    const check = (code: string) => validateAndSanitizeSeedPayload(seed, { code }).details.map((d) => d.expected)

    expect(check('aaa')).toEqual([])
    expect(check('')).toEqual([])
    expect(check('aab')).toContain('string(pattern:a+)')
    expect(check('a'.repeat(1001))).toContain('string(max:1000)')
  })
})

describe('unique index lifecycle', () => {
  const state = { tables: new Map([['content_parts', new Set(['id', 'slug', 'status', 'name', 'sku', 'created_at', 'updated_at', 'deleted_at'])]]), indexes: [], foreignTables: new Set<string>(), notNullColumns: new Set<string>(), triggers: [] }
  const drop = 'DROP INDEX IF EXISTS "uq_parts:sku";'

  it('planExtendSeed drops the index only of a field that stopped being unique', () => {
    const relaxed = seedOf({ ...sku, policies: {} })

    const plan = planExtendSeed(relaxed, state, seedOf(sku))
    const unchanged = planExtendSeed(seedOf(sku), state, seedOf(sku))

    expect(plan.statements).toContain(drop)
    expect(unchanged.statements).not.toContain(drop)
  })

  it('dropping the column drops its unique index first', () => {
    const statements = generateDropColumn(seedOf(sku), 'sku', createdState(seedOf(sku)))

    expect(statements.indexOf(drop)).toBeGreaterThanOrEqual(0)
    expect(statements.indexOf(drop)).toBeLessThan(statements.findIndex((s) => s.includes('DROP COLUMN')))
  })

  it('renaming the column recreates the index under the new alias', () => {
    const statements = generateRenameColumn(seedOf(sku), 'sku', 'code', createdState(seedOf(sku)))

    expect(statements).toContain(drop)
    expect(statements.some((s) => s.startsWith('CREATE UNIQUE INDEX IF NOT EXISTS "uq_parts:code" ON content_parts(code)'))).toBe(true)
  })
})
