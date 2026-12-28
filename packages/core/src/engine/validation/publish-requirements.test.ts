// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import { MAX_VALIDATION_ISSUES } from './limits.js'
import { publishRequirementIssues } from './publish-requirements.js'
import type { LocaleConfig } from '../localization/localization.js'
import type { Branch, Seed } from '../types.js'

const CONFIG: LocaleConfig = { locales: ['it', 'en'], defaultLocale: 'it' }
const IMAGE = 'https://x.test/a.png'

const FIELDS: Branch[] = [
  { id: 'br_image', alias: 'image', label: 'Image', type: 'file', requiredOnCreate: true, requiredOnUpdate: true },
  { id: 'br_alt', alias: 'alt', label: 'Alt', type: 'text', localized: true, requiredOnCreate: true, requiredOnUpdate: true },
]
const SEED: Pick<Seed, 'branches'> = {
  branches: [
    { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_summary', alias: 'summary', label: 'Summary', type: 'text', requiredOnUpdate: true },
    { id: 'br_cover', alias: 'cover', label: 'Cover', type: 'group', fields: FIELDS },
    { id: 'br_gallery', alias: 'gallery', label: 'Gallery', type: 'repeater', fields: FIELDS },
  ],
}
const COMPLETE = { title: 'Shoe', summary: 'Blue' }

const missing = (live: Record<string, unknown>, draft: Record<string, unknown> | null, isPublished: boolean) =>
  publishRequirementIssues(SEED, { live, draft, isPublished }, CONFIG).map((issue) => issue.field)

describe('publishRequirementIssues', () => {
  it('describes a missing field with its path', () => {
    const issues = publishRequirementIssues(SEED, { live: COMPLETE, draft: { cover: { image: IMAGE } }, isPublished: true }, CONFIG)

    expect(issues).toEqual([{
      field: 'cover.alt', expected: 'required-field', received: 'empty', message: "Field 'cover.alt' is required to publish",
    }])
  })

  it('applies requiredOnCreate to the first publication, also without a saved draft', () => {
    expect(missing({ summary: null, title: '' }, null, false)).toEqual(['title'])
  })

  it('applies requiredOnUpdate to a published entry, including fields the draft does not touch', () => {
    expect(missing({ title: null, summary: null }, { cover: null }, true)).toEqual(['summary'])
  })

  it('refuses to clear a field required on create', () => {
    expect(missing(COMPLETE, { title: null }, true)).toEqual(['title'])
  })

  it('ignores an optional group whose sub-fields are all empty', () => {
    expect(missing(COMPLETE, { cover: { image: '', alt: { it: '' } } }, true)).toEqual([])
  })

  it('reports each incomplete repeater row', () => {
    const draft = { gallery: [{ _id: 'r1', image: IMAGE, alt: { it: 'Suola' } }, { _id: 'r2', image: IMAGE }] }

    expect(missing(COMPLETE, draft, true)).toEqual(['gallery[1].alt'])
  })

  it('needs the default translation of a localized sub-field the draft adds', () => {
    expect(missing(COMPLETE, { cover: { image: IMAGE, alt: { en: 'Shoe' } } }, true)).toEqual(['cover.alt'])
  })

  it('does not blame the draft for a default translation the live entry already lacked', () => {
    const live = { ...COMPLETE, cover: { image: IMAGE } }

    expect(missing(live, { cover: { image: IMAGE, alt: { en: 'Shoe' } } }, true)).toEqual([])
  })

  it('matches a repeater row with its live version by _id', () => {
    const live = { ...COMPLETE, gallery: [{ _id: 'r1', image: IMAGE }] }
    const draft = { gallery: [{ _id: 'r2', image: IMAGE }, { _id: 'r1', image: IMAGE, alt: { en: 'Sole' } }] }

    expect(missing(live, draft, true)).toEqual(['gallery[0].alt'])
  })

  it('reports at most MAX_VALIDATION_ISSUES errors', () => {
    const gallery = Array.from({ length: MAX_VALIDATION_ISSUES + 1 }, (_, index) => ({ _id: `r${index}` }))

    expect(missing(COMPLETE, { gallery }, true)).toHaveLength(MAX_VALIDATION_ISSUES)
  })
})
