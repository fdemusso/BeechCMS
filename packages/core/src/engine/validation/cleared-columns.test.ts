// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import { clearedRequiredColumnIssues } from './cleared-columns.js'
import type { Branch, Seed } from '../types.js'

const BRANCHES: Branch[] = [
  { id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true },
  { id: 'br_02', alias: 'title', label: 'Title', type: 'text', localized: true, requiredOnCreate: true },
  { id: 'br_03', alias: 'note', label: 'Note', type: 'text' },
  { id: 'br_04', alias: 'tags', label: 'Related', type: 'relation', targetSeed: 'tags', multiple: true, requiredOnCreate: true },
]
const SEED: Pick<Seed, 'branches'> = { branches: BRANCHES }
const STORED = { name: 'first', title: { it: 'Scarpa' }, note: 'x', tags: ['a'] }

describe('clearedRequiredColumnIssues', () => {
  it('reports a field required on create that the update empties', () => {
    const issues = clearedRequiredColumnIssues(SEED, STORED, { name: null })

    expect(issues).toEqual([expect.objectContaining({ field: 'name', expected: 'required-field', received: 'empty' })])
  })

  it('reports a localized field left without translations', () => {
    const issues = clearedRequiredColumnIssues(SEED, STORED, { title: { it: null } })

    expect(issues.map((issue) => issue.field)).toEqual(['title'])
  })

  it.each([
    ['a field the update omits', {}],
    ['an undefined value, which is not written', { name: undefined }],
    ['an empty string, which the column accepts', { name: '' }],
    ['an optional field', { note: null }],
    ['a multi-relation, which has no column', { tags: null }],
  ])('reports nothing for %s', (_label, merged) => {
    const issues = clearedRequiredColumnIssues(SEED, STORED, merged)

    expect(issues).toEqual([])
  })

  it('reports nothing for a field that was already empty', () => {
    const issues = clearedRequiredColumnIssues(SEED, { ...STORED, name: null }, { name: null })

    expect(issues).toEqual([])
  })

  it('reports the field when the stored entry is unknown', () => {
    const issues = clearedRequiredColumnIssues(SEED, null, { name: null })

    expect(issues.map((issue) => issue.field)).toEqual(['name'])
  })
})
