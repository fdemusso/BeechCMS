// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import { defineSeed } from '../engine/seeds/define-seed.js'
import { confidentialExportAliases, toExportRecord } from './confidential.js'
import { exportColumns } from './row-mapping.js'

const people = defineSeed({
  slug: 'people',
  label: 'People',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential' } },
    { id: 'br_03', alias: 'pin', label: 'Pin', type: 'text', policies: { classification: 'restricted' } },
    { id: 'br_04', alias: 'phone', label: 'Phone', type: 'text', policies: { visibility: 'masked' } },
    { id: 'br_05', alias: 'memo', label: 'Memo', type: 'text', policies: { classification: 'confidential', visibility: 'hidden' } },
  ],
})

const record = { id: 'e1', title: 'Ada', email: 'ada@example.com', pin: 'hashed', phone: '••••••••', memo: 'x' }

describe('export of protected fields', () => {
  it('leaves every protected field out of the columns and the rows', () => {
    const row = toExportRecord(people, record)

    expect(Object.keys(row)).toEqual(['id', 'title'])
    expect(exportColumns(people)).not.toContain('email')
    expect(exportColumns(people)).not.toContain('confidential:email')
  })

  it('names a requested confidential field with the prefix, and no other protected one', () => {
    const row = toExportRecord(people, record, { includeConfidential: true })

    expect(row).toEqual({ id: 'e1', title: 'Ada', 'confidential:email': 'ada@example.com' })
    expect(exportColumns(people, { includeConfidential: true })).toContain('confidential:email')
  })

  it('lists the aliases an export carries only on request', () => {
    const aliases = confidentialExportAliases(people)

    expect(aliases).toEqual(['email'])
  })
})
