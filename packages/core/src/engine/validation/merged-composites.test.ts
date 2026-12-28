// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { MAX_VALIDATION_ISSUES } from './limits.js'
import { ambiguousRowIssues, mergedCompositeIssues } from './merged-composites.js'
import type { LocaleConfig } from '../localization/localization.js'
import type { Branch, Seed } from '../types.js'

const CONFIG: LocaleConfig = { locales: ['it', 'en'], defaultLocale: 'it' }

const FIELDS: Branch[] = [
  { id: 'br_image', alias: 'image', label: 'Image', type: 'file', requiredOnUpdate: true },
  { id: 'br_alt', alias: 'alt', label: 'Alt', type: 'text', localized: true, requiredOnUpdate: true },
]
const COVER: Branch = { id: 'br_cover', alias: 'cover', label: 'Cover', type: 'group', fields: FIELDS }
const GALLERY: Branch = { id: 'br_gallery', alias: 'gallery', label: 'Gallery', type: 'repeater', fields: FIELDS }
const SEED: Pick<Seed, 'branches'> = { branches: [COVER, GALLERY] }

const IMAGE = 'https://x.test/a.png'

describe('mergedCompositeIssues', () => {
  it('reports a required localized sub-field lacking the default language', () => {
    const issues = mergedCompositeIssues(SEED, null, { cover: { image: IMAGE, alt: { en: 'Shoe' } } }, CONFIG)

    expect(issues).toEqual([{
      field: 'cover.alt', expected: 'non-empty(required)', received: 'empty', message: "Field 'cover.alt' cannot be empty for update",
    }])
  })

  it('reports an empty required non-localized sub-field', () => {
    const stored = { cover: { alt: { it: 'x' } } }

    const issues = mergedCompositeIssues(SEED, stored, { cover: { alt: { it: 'x' } } }, CONFIG)

    expect(issues.map((issue) => issue.field)).toEqual(['cover.image'])
  })

  it('reports nothing for an optional null group', () => {
    const issues = mergedCompositeIssues(SEED, null, { cover: null }, CONFIG)

    expect(issues).toEqual([])
  })

  it('reports a required null group', () => {
    const seed = { branches: [{ ...COVER, requiredOnUpdate: true }] }

    const issues = mergedCompositeIssues(seed, null, { cover: null }, CONFIG)

    expect(issues).toEqual([expect.objectContaining({ field: 'cover', expected: 'required-field' })])
  })

  it('accepts a plain value stored before localization was turned on', () => {
    const issues = mergedCompositeIssues(SEED, null, { cover: { image: IMAGE, alt: 'Scarpa' } }, CONFIG)

    expect(issues).toEqual([])
  })

  it('ignores a group without localized sub-fields', () => {
    const seed = { branches: [{ ...COVER, fields: [FIELDS[0]] }] }

    const issues = mergedCompositeIssues(seed, null, { cover: {} }, CONFIG)

    expect(issues).toEqual([])
  })

  it('returns an empty list without a language configuration', () => {
    const issues = mergedCompositeIssues(SEED, null, { cover: {} }, undefined)

    expect(issues).toEqual([])
  })

  it('reports gallery[1].alt when a new row lacks the required default language', () => {
    const merged = { gallery: [{ _id: 'a', image: IMAGE, alt: { it: 'Uno' } }, { _id: 'b', image: IMAGE, alt: { en: 'Two' } }] }

    const issues = mergedCompositeIssues(SEED, { gallery: [merged.gallery[0]] }, merged, CONFIG)

    expect(issues.map((issue) => issue.field)).toEqual(['gallery[1].alt'])
  })

  it('reports a default translation cleared by this write', () => {
    const stored = { cover: { image: IMAGE, alt: { it: 'Scarpa', en: 'Shoe' } } }

    const issues = mergedCompositeIssues(SEED, stored, { cover: { image: IMAGE, alt: { en: 'Shoe' } } }, CONFIG)

    expect(issues.map((issue) => issue.field)).toEqual(['cover.alt'])
  })

  it('reports at most MAX_VALIDATION_ISSUES errors', () => {
    const gallery = Array.from({ length: MAX_VALIDATION_ISSUES }, (_, index) => ({ _id: `row-${index}` }))

    const issues = mergedCompositeIssues(SEED, null, { gallery }, CONFIG)

    expect(issues).toHaveLength(MAX_VALIDATION_ISSUES)
  })

  it('reports no default translation that the stored group or row already lacked', () => {
    const value = { image: IMAGE, alt: { en: 'Shoe' } }
    const stored = { cover: value, gallery: [{ _id: 'a', ...value }] }

    const issues = mergedCompositeIssues(SEED, stored, stored, CONFIG)

    expect(issues).toEqual([])
  })
})

describe('ambiguousRowIssues', () => {
  const translated = { gallery: [{ _id: 'a', alt: { it: 'Uno', en: 'One' } }, { _id: 'b', alt: { it: 'Due' } }] }

  it('reports rows without _id when a stored row with translations is missing', () => {
    const issues = ambiguousRowIssues(SEED, translated, { gallery: [{ alt: 'Uno' }] }, CONFIG)

    expect(issues).toEqual([{
      field: 'gallery[0]._id', expected: 'row-id', received: 'missing',
      message: "Send '_id' for every row of 'gallery': a stored row with translations is missing",
    }])
  })

  it.each([
    ['new rows without _id while every stored row is sent back', translated, [{ _id: 'a' }, { _id: 'b' }, { alt: 'Tre' }]],
    ['a removed row when every sent row has its _id', translated, [{ _id: 'b' }]],
    ['rows without _id over stored rows holding only the default language', { gallery: [{ _id: 'b', alt: { it: 'Due' } }] }, [{ alt: 'x' }]],
    ['an empty list', translated, []],
  ])('accepts %s', (_label, stored, gallery) => {
    const issues = ambiguousRowIssues(SEED, stored, { gallery }, CONFIG)

    expect(issues).toEqual([])
  })

  it('reports at most MAX_VALIDATION_ISSUES errors', () => {
    const gallery = Array.from({ length: MAX_VALIDATION_ISSUES + 1 }, () => ({ alt: 'x' }))

    const issues = ambiguousRowIssues(SEED, translated, { gallery }, CONFIG)

    expect(issues).toHaveLength(MAX_VALIDATION_ISSUES)
  })

  it('treats a null or empty _id as missing', () => {
    const issues = ambiguousRowIssues(SEED, translated, { gallery: [{ _id: null }, { _id: '' }] }, CONFIG)

    expect(issues.map((issue) => issue.field)).toEqual(['gallery[0]._id', 'gallery[1]._id'])
  })
})
