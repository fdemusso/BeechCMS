// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { validateAndSanitizeSeedPayload } from './index.js'
import type { LocaleConfig } from '../localization/localization.js'
import type { Seed } from '../types.js'

const CONFIG: LocaleConfig = { locales: ['it', 'en', 'pt-BR'], defaultLocale: 'it' }

const LOCALIZED_SEED: Seed = {
  slug: 'products',
  label: 'Product',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_title', alias: 'title', label: 'Title', type: 'text', localized: true, requiredOnCreate: true },
    { id: 'br_body', alias: 'body', label: 'Body', type: 'richtext', localized: true },
    { id: 'br_meta', alias: 'meta', label: 'Meta', type: 'json', localized: true },
    { id: 'br_code', alias: 'code', label: 'Code', type: 'text' },
  ],
}

const SAFE_DOC = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Scarpa' }] }] }
const DANGEROUS_DOC = {
  type: 'doc',
  content: [{
    type: 'paragraph',
    content: [{
      type: 'text',
      text: 'click me',
      marks: [{ type: 'link', attrs: { href: 'javascript:alert(document.cookie)' } }],
    }],
  }],
}

describe('validateAndSanitizeSeedPayload — localized branches', () => {
  it('wraps a plain string under the default locale', () => {
    const result = validateAndSanitizeSeedPayload(LOCALIZED_SEED, { title: 'Scarpa' }, { localeConfig: CONFIG })

    expect(result.data.title).toEqual({ it: 'Scarpa' })
    expect(result.details).toEqual([])
  })

  it('accepts a dictionary and drops unregistered locales', () => {
    const result = validateAndSanitizeSeedPayload(
      LOCALIZED_SEED,
      { title: { it: 'Scarpa', en: 'Shoe', de: 'Schuh' } },
      { localeConfig: CONFIG },
    )

    expect(result.data.title).toEqual({ it: 'Scarpa', en: 'Shoe' })
  })

  it('marks a blank translation as a null clear-marker', () => {
    const result = validateAndSanitizeSeedPayload(
      LOCALIZED_SEED,
      { title: { it: 'Scarpa', en: '' } },
      { localeConfig: CONFIG },
    )

    expect(result.data.title).toEqual({ it: 'Scarpa', en: null })
  })

  it('reports a per-locale type error at alias.locale', () => {
    const result = validateAndSanitizeSeedPayload(
      LOCALIZED_SEED,
      { title: { it: 'Scarpa', en: 42 } },
      { localeConfig: CONFIG },
    )

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'title.en', expected: 'string' }))
    expect(result.data).not.toHaveProperty('title')
  })

  it('reports a plain-value type error at the alias itself', () => {
    const result = validateAndSanitizeSeedPayload(LOCALIZED_SEED, { title: 42 }, { localeConfig: CONFIG })

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'title', expected: 'string' }))
  })

  it('flags dangerous richtext in one translation as alias.locale', () => {
    const result = validateAndSanitizeSeedPayload(
      LOCALIZED_SEED,
      { title: 'Scarpa', body: { it: SAFE_DOC, en: DANGEROUS_DOC } },
      { localeConfig: CONFIG },
    )

    expect(result.dangerousFields).toEqual(['body.en'])
  })

  it('satisfies requiredOnCreate with the default locale alone', () => {
    const result = validateAndSanitizeSeedPayload(
      LOCALIZED_SEED,
      { title: { it: 'Scarpa' } },
      { localeConfig: CONFIG },
    )

    expect(result.requiredFieldsMissing).toEqual([])
  })

  it('reports requiredOnCreate when only a non-default locale is provided', () => {
    const result = validateAndSanitizeSeedPayload(
      LOCALIZED_SEED,
      { title: { en: 'Shoe' } },
      { localeConfig: CONFIG },
    )

    expect(result.requiredFieldsMissing).toEqual(['title'])
  })

  it('treats localized branches as their base type when no localeConfig is passed', () => {
    const result = validateAndSanitizeSeedPayload(LOCALIZED_SEED, { title: { it: 'x' } })

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'title', expected: 'string' }))
  })

  it('returns null for an explicit null when allowNull is true', () => {
    const result = validateAndSanitizeSeedPayload(
      LOCALIZED_SEED,
      { title: null },
      { localeConfig: CONFIG, allowNull: true, enforceRequiredFields: false },
    )

    expect(result.data.title).toBeNull()
  })

  it('leaves non-localized branches untouched', () => {
    const result = validateAndSanitizeSeedPayload(
      LOCALIZED_SEED,
      { title: 'Scarpa', code: { it: 'x' } },
      { localeConfig: CONFIG },
    )

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'code', expected: 'string' }))
  })

  const REQUIRED_ON_UPDATE_SEED: Seed = {
    ...LOCALIZED_SEED,
    branches: [
      ...LOCALIZED_SEED.branches,
      { id: 'br_summary', alias: 'summary', label: 'Summary', type: 'text', localized: true, requiredOnUpdate: true },
    ],
  }

  it('satisfies requiredOnUpdate with an update that leaves the default locale untouched', () => {
    const result = validateAndSanitizeSeedPayload(
      REQUIRED_ON_UPDATE_SEED,
      { summary: { en: 'Shoe' } },
      { localeConfig: CONFIG, operation: 'update' },
    )

    expect(result.requiredFieldsMissing).toEqual([])
  })

  it('satisfies requiredOnUpdate when the branch is omitted entirely (patch semantics)', () => {
    // Dashboard's buildLocalizedPatch omits a localized branch completely when no locale was
    // touched in the edit session — this must not trip requiredOnUpdate for untouched fields.
    const result = validateAndSanitizeSeedPayload(
      REQUIRED_ON_UPDATE_SEED,
      { code: 'x' },
      { localeConfig: CONFIG, operation: 'update' },
    )

    expect(result.requiredFieldsMissing).toEqual([])
    // Regression: the compiled object schema must not mark a required localized branch as a
    // non-optional key on update either — otherwise Zod fails the whole payload's parse (because
    // the key is entirely absent) and every other submitted field is silently dropped from `data`,
    // surfacing only the generic "no valid fields" error with nothing to highlight in the editor.
    expect(result.data).toEqual({ code: 'x' })
    expect(result.hasAnyValidField).toBe(true)
    expect(result.details).toEqual([])
  })

  it('reports requiredOnUpdate when an update clears the default locale', () => {
    const result = validateAndSanitizeSeedPayload(
      REQUIRED_ON_UPDATE_SEED,
      { summary: { it: '' } },
      { localeConfig: CONFIG, operation: 'update' },
    )

    expect(result.requiredFieldsMissing).toEqual(['summary'])
  })
})

describe('validateAndSanitizeSeedPayload — localized sub-fields', () => {
  const fields: Seed['branches'] = [
    { id: 'br_image', alias: 'image', label: 'Image', type: 'file' },
    { id: 'br_alt', alias: 'alt', label: 'Alt', type: 'text', localized: true, requiredOnCreate: true, requiredOnUpdate: true },
    { id: 'br_note', alias: 'note', label: 'Note', type: 'richtext', localized: true },
    { id: 'br_data', alias: 'data', label: 'Data', type: 'json', localized: true },
  ]
  const seed: Seed = {
    slug: 'media',
    label: 'Media',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_title', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_cover', alias: 'cover', label: 'Cover', type: 'group', fields },
      { id: 'br_gallery', alias: 'gallery', label: 'Gallery', type: 'repeater', fields },
    ],
  }
  const requiredGroupSeed: Seed = {
    ...seed,
    branches: [{ id: 'br_cover', alias: 'cover', label: 'Cover', type: 'group', requiredOnUpdate: true, fields }],
  }
  const create = { localeConfig: CONFIG }
  const update = { localeConfig: CONFIG, operation: 'update', allowNull: true } as const

  it('wraps a plain sub-field value under the default language', () => {
    const result = validateAndSanitizeSeedPayload(seed, { cover: { alt: 'Scarpa' } }, create)

    expect(result.details).toEqual([])
    expect(result.data.cover).toEqual({ alt: { it: 'Scarpa' } })
  })

  it('reports a wrong type at cover.alt.en', () => {
    const result = validateAndSanitizeSeedPayload(seed, { cover: { alt: { it: 'Scarpa', en: 42 } } }, create)

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'cover.alt.en', expected: 'string' }))
  })

  it('reports a wrong type at gallery[0].alt.en', () => {
    const result = validateAndSanitizeSeedPayload(seed, { gallery: [{ alt: { it: 'Scarpa', en: 42 } }] }, create)

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'gallery[0].alt.en' }))
  })

  it('marks a dangerous richtext translation of a sub-field', () => {
    const result = validateAndSanitizeSeedPayload(seed, { cover: { alt: 'x', note: { en: DANGEROUS_DOC } } }, create)

    expect(result.dangerousFields).toEqual(['cover.note.en'])
  })

  it('reports cover.alt on create when only a non-default language is sent', () => {
    const result = validateAndSanitizeSeedPayload(seed, { cover: { alt: { en: 'Shoe' } } }, create)

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'cover.alt' }))
  })

  it('treats an optional group holding only empty translations as absent on create', () => {
    const result = validateAndSanitizeSeedPayload(seed, { title: 'x', cover: { image: '', alt: { it: null } } }, create)

    expect(result.details).toEqual([])
    expect(result.data).not.toHaveProperty('cover')
  })

  it('reports cover.alt as non-empty(required) on create when the key is missing', () => {
    const result = validateAndSanitizeSeedPayload(seed, { cover: { note: SAFE_DOC } }, create)

    expect(result.details).toContainEqual(expect.objectContaining({ field: 'cover.alt', expected: 'non-empty(required)' }))
  })

  it('accepts a partial group on update without reporting required sub-fields', () => {
    const result = validateAndSanitizeSeedPayload(seed, { cover: { alt: { en: 'Shoe' } } }, update)

    expect(result.details).toEqual([])
    expect(result.data.cover).toEqual({ alt: { en: 'Shoe' } })
  })

  it.each([
    ['accepts', 'an object', {}, []],
    ['reports', 'null', null, ['cover']],
  ])('%s a required group sent as %s on update', (_outcome, _label, cover, missing) => {
    const result = validateAndSanitizeSeedPayload(requiredGroupSeed, { cover }, update)

    expect(result.requiredFieldsMissing).toEqual(missing)
  })

  it('reports an omitted required group on update', () => {
    const result = validateAndSanitizeSeedPayload(requiredGroupSeed, {}, update)

    expect(result.requiredFieldsMissing).toEqual(['cover'])
  })

  it('treats a group of empty translations as absent on update when null is not allowed', () => {
    const result = validateAndSanitizeSeedPayload(seed, { title: 'x', cover: { alt: { it: null } } }, {
      ...update,
      allowNull: false,
    })

    expect(result.data).not.toHaveProperty('cover')
  })

  it('accepts a partial row on update without reporting required sub-fields', () => {
    const result = validateAndSanitizeSeedPayload(seed, { gallery: [{ _id: 'a', alt: { en: 'Shoe' } }] }, update)

    expect(result.details).toEqual([])
  })

  it('drops an unregistered language in a group and in a repeater row', () => {
    const result = validateAndSanitizeSeedPayload(
      seed,
      { cover: { alt: { it: 'A', de: 'B' } }, gallery: [{ alt: { it: 'C', de: 'D' } }] },
      create,
    )

    expect(result.data).toEqual({ cover: { alt: { it: 'A' } }, gallery: [{ alt: { it: 'C' } }] })
  })

  it('treats a json object with no registered language as the default value', () => {
    const result = validateAndSanitizeSeedPayload(seed, { cover: { alt: 'x', data: { url: 'u' } } }, create)

    expect(result.data.cover).toEqual({ alt: { it: 'x' }, data: { it: { url: 'u' } } })
  })

  it('validates sub-fields as their base type without a language configuration', () => {
    const result = validateAndSanitizeSeedPayload(seed, { cover: { alt: 'Scarpa' } })

    expect(result.data.cover).toEqual({ alt: 'Scarpa' })
  })
})
