// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { defineSeed } from '../engine/seeds/define-seed.js'
import { PrivacyService } from '../engine/privacy/privacy.service.js'
import type { Branch } from '../engine/types.js'
import type { LocaleConfig } from '../engine/localization/localization.js'
import {
  checkEntryTemplateFields,
  checkEntryTemplateValuesForUse,
  createEntryTemplateInputSchema,
  openEntryTemplateValues,
  parseStoredEntryTemplateValues,
  sealEntryTemplateValues,
  updateEntryTemplateInputSchema,
  type StoredEntryTemplateValues,
} from './entry-template.js'

// @beechcms/testing depends on @beechcms/core, so core suites cannot import the canonical seeds.
const CONTACTS = defineSeed({
  slug: 'contacts',
  label: 'Contact',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential' } },
    { id: 'br_03', alias: 'pin', label: 'Pin', type: 'text', policies: { privacy: 'hash' } },
    { id: 'br_04', alias: 'count', label: 'Count', type: 'number' },
    { id: 'br_05', alias: 'summary', label: 'Summary', type: 'text', localized: true },
  ] as Branch[],
})

const RENAMED_CONTACTS = defineSeed({
  ...CONTACTS,
  branches: CONTACTS.branches.map((branch) => (branch.id === 'br_01' ? { ...branch, alias: 'headline' } : branch)),
})

const LOCALES: LocaleConfig = { locales: ['en', 'it'], defaultLocale: 'en' }
const privacy = new PrivacyService('test-master-key-32-chars-long!!')
const ADMIN_VIEW = { canReadConfidential: true, localeConfig: LOCALES }
const PLAIN_VIEW = { canReadConfidential: false, localeConfig: LOCALES }

describe('createEntryTemplateInputSchema', () => {
  it('trims the name and defaults missing values to an empty object', () => {
    const result = createEntryTemplateInputSchema.safeParse({ name: '  Weekly  ' })

    expect(result.success).toBe(true)
    expect(result.data).toEqual({ name: 'Weekly', values: {} })
  })

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
    ['81 characters', 'x'.repeat(81)],
  ])('refuses a %s name', (_label, name) => {
    const result = createEntryTemplateInputSchema.safeParse({ name })

    expect(result.success).toBe(false)
  })

  it('accepts an 80-character name', () => {
    const result = createEntryTemplateInputSchema.safeParse({ name: 'x'.repeat(80) })

    expect(result.success).toBe(true)
  })
})

describe('updateEntryTemplateInputSchema', () => {
  it('refuses a body with neither name nor values', () => {
    const result = updateEntryTemplateInputSchema.safeParse({})

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('Provide at least one of name, values')
  })

  it('accepts a body with only values', () => {
    const result = updateEntryTemplateInputSchema.safeParse({ values: {} })

    expect(result.success).toBe(true)
  })
})

describe('checkEntryTemplateFields', () => {
  it('reports unknown-field for an alias the seed lacks and for slug and status', () => {
    const issues = checkEntryTemplateFields(CONTACTS, { nope: 1, slug: 'x', status: 'draft' })

    expect(issues).toEqual([
      { alias: 'nope', code: 'unknown-field' },
      { alias: 'slug', code: 'unknown-field' },
      { alias: 'status', code: 'unknown-field' },
    ])
  })

  it('reports restricted-field for a hash-classified branch', () => {
    const issues = checkEntryTemplateFields(CONTACTS, { pin: '1234' })

    expect(issues).toEqual([{ alias: 'pin', code: 'restricted-field' }])
  })

  it('returns no issue for public, confidential and localized aliases', () => {
    const issues = checkEntryTemplateFields(CONTACTS, { title: 'a', email: 'a@b.c', summary: { en: 'x' } })

    expect(issues).toEqual([])
  })
})

describe('sealEntryTemplateValues', () => {
  it('keys the blob by branch id, not alias', async () => {
    const stored = await sealEntryTemplateValues(CONTACTS, { title: 'Weekly', count: 3 }, privacy)

    expect(stored).toEqual({ br_01: { v: 'Weekly' }, br_04: { v: 3 } })
  })

  it('stores a confidential value as enc whose ciphertext does not contain the plaintext', async () => {
    const stored = await sealEntryTemplateValues(CONTACTS, { email: 'ada@example.com' }, privacy)

    const entry = stored.br_02
    expect(entry).toHaveProperty('enc')
    expect((entry as { enc: string }).enc).not.toContain('ada@example.com')
  })

  it('stores a public value as v unchanged', async () => {
    const stored = await sealEntryTemplateValues(CONTACTS, { summary: { en: 'Hi', it: 'Ciao' } }, privacy)

    expect(stored.br_05).toEqual({ v: { en: 'Hi', it: 'Ciao' } })
  })
})

describe('openEntryTemplateValues', () => {
  it('round-trips sealed values back to alias-keyed values in seed branch order', async () => {
    const input = { summary: { en: 'Hi' }, email: 'ada@example.com', title: 'Weekly' }
    const stored = await sealEntryTemplateValues(CONTACTS, input, privacy)

    const opened = await openEntryTemplateValues(CONTACTS, stored, privacy, ADMIN_VIEW)

    expect(opened.concealed).toEqual([])
    expect(opened.values).toEqual(input)
    expect(Object.keys(opened.values)).toEqual(['title', 'email', 'summary'])
  })

  it('drops a stored key whose branch id no longer exists without throwing', async () => {
    const stored: StoredEntryTemplateValues = { br_01: { v: 'Weekly' }, br_99: { v: 'stale' } }

    const opened = await openEntryTemplateValues(CONTACTS, stored, privacy, ADMIN_VIEW)

    expect(opened.values).toEqual({ title: 'Weekly' })
  })

  it('conceals a confidential value for a caller who cannot read confidential values and lists its alias', async () => {
    const stored = await sealEntryTemplateValues(CONTACTS, { title: 'Weekly', email: 'ada@example.com' }, privacy)

    const opened = await openEntryTemplateValues(CONTACTS, stored, privacy, PLAIN_VIEW)

    expect(opened.values).toEqual({ title: 'Weekly' })
    expect(opened.concealed).toEqual(['email'])
  })

  it('conceals a plain v value on a branch that is now confidential', async () => {
    const stored: StoredEntryTemplateValues = { br_02: { v: 'legacy@example.com' } }

    const opened = await openEntryTemplateValues(CONTACTS, stored, privacy, PLAIN_VIEW)

    expect(opened.values).toEqual({})
    expect(opened.concealed).toEqual(['email'])
  })

  it('drops a value on a branch that is now restricted', async () => {
    const stored: StoredEntryTemplateValues = { br_03: { v: '1234' } }

    const opened = await openEntryTemplateValues(CONTACTS, stored, privacy, ADMIN_VIEW)

    expect(opened).toEqual({ values: {}, concealed: [] })
  })

  it('drops an enc value that fails to decrypt instead of throwing', async () => {
    const stored: StoredEntryTemplateValues = { br_02: { enc: 'v1:not-base64:not-base64' }, br_01: { v: 'Weekly' } }

    const opened = await openEntryTemplateValues(CONTACTS, stored, privacy, ADMIN_VIEW)

    expect(opened.values).toEqual({ title: 'Weekly' })
  })

  it('drops locale keys outside the locale config', async () => {
    const stored: StoredEntryTemplateValues = { br_05: { v: { en: 'Hi', fr: 'Salut' } } }

    const opened = await openEntryTemplateValues(CONTACTS, stored, privacy, ADMIN_VIEW)

    expect(opened.values).toEqual({ summary: { en: 'Hi' } })
  })

  it('drops a locale dictionary left empty after trimming', async () => {
    const stored: StoredEntryTemplateValues = { br_05: { v: { fr: 'Salut' } } }

    const opened = await openEntryTemplateValues(CONTACTS, stored, privacy, ADMIN_VIEW)

    expect(opened.values).toEqual({})
  })

  it('keeps the alias after a field rename because the binding is the branch id', async () => {
    const stored = await sealEntryTemplateValues(CONTACTS, { title: 'Weekly' }, privacy)

    const opened = await openEntryTemplateValues(RENAMED_CONTACTS, stored, privacy, ADMIN_VIEW)

    expect(opened.values).toEqual({ headline: 'Weekly' })
  })
})

describe('openEntryTemplateValues — localized sub-fields', () => {
  const fields: Branch[] = [
    { id: 'br_10', alias: 'image', label: 'Image', type: 'file' },
    { id: 'br_11', alias: 'alt', label: 'Alt', type: 'text', localized: true },
  ]
  const GALLERIES = defineSeed({
    slug: 'galleries',
    label: 'Gallery',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_02', alias: 'cover', label: 'Cover', type: 'group', fields },
      { id: 'br_03', alias: 'shots', label: 'Shots', type: 'repeater', fields },
    ] as Branch[],
  })

  it('drops an unregistered language from a group sub-field', async () => {
    const stored: StoredEntryTemplateValues = { br_02: { v: { alt: { en: 'Shoe', de: 'Schuh' } } } }

    const opened = await openEntryTemplateValues(GALLERIES, stored, privacy, ADMIN_VIEW)

    expect(opened.values).toEqual({ cover: { alt: { en: 'Shoe' } } })
  })

  it('omits a group left without values after pruning', async () => {
    const stored: StoredEntryTemplateValues = { br_02: { v: { alt: { de: 'Schuh' } } } }

    const opened = await openEntryTemplateValues(GALLERIES, stored, privacy, ADMIN_VIEW)

    expect(opened.values).toEqual({})
  })

  it('keeps a repeater row that lost its localized sub-field', async () => {
    const stored: StoredEntryTemplateValues = { br_03: { v: [{ _id: 'a', alt: { de: 'Schuh' } }] } }

    const opened = await openEntryTemplateValues(GALLERIES, stored, privacy, ADMIN_VIEW)

    expect(opened.values).toEqual({ shots: [{ _id: 'a' }] })
  })
})

describe('checkEntryTemplateValuesForUse', () => {
  const USE_OPTIONS = { idGenerator: undefined, localeConfig: LOCALES }

  it('keeps every value that fits its field and reports no issue', () => {
    const values = { title: 'Weekly', count: 3 }

    const check = checkEntryTemplateValuesForUse(CONTACTS, values, USE_OPTIONS)

    expect(check.values).toEqual(values)
    expect(check.issues).toEqual([])
  })

  it('leaves out a value that no longer fits its field type and keeps the others', () => {
    const values = { title: 'Weekly', count: 'many' }

    const check = checkEntryTemplateValuesForUse(CONTACTS, values, USE_OPTIONS)

    expect(check.values).toEqual({ title: 'Weekly' })
    expect(check.issues.map((issue) => issue.field)).toEqual(['count'])
  })

  it('returns a kept localized dictionary unchanged rather than the engine sanitized patch', () => {
    const summary = { en: 'Hi', it: 'Ciao' }

    const check = checkEntryTemplateValuesForUse(CONTACTS, { summary }, USE_OPTIONS)

    expect(check.values.summary).toBe(summary)
    expect(check.issues).toEqual([])
  })
})

describe('parseStoredEntryTemplateValues', () => {
  it.each([
    ['null', null],
    ['an array', [{ v: 1 }]],
    ['a string', 'br_01'],
  ])('returns an empty object for %s', (_label, raw) => {
    const stored = parseStoredEntryTemplateValues(raw)

    expect(stored).toEqual({})
  })

  it('drops entries with a non-br key or a malformed envelope', () => {
    const stored = parseStoredEntryTemplateValues({
      br_01: { v: 'ok' },
      br_02: { enc: 'v1:a:b' },
      title: { v: 'alias key' },
      br_03: { enc: 42 },
      br_04: 'raw',
      br_05: {},
      br_06: null,
    })

    expect(stored).toEqual({ br_01: { v: 'ok' }, br_02: { enc: 'v1:a:b' } })
  })
})
