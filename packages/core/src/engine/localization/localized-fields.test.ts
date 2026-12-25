// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import {
  asLocaleDictionaries,
  carriesLocalizedContent,
  hasLocalizedSubFields,
  localizedAliasesIn,
  mergeLocalizedFields,
  resolveLocalizedFields,
} from './localized-fields.js'
import type { LocaleConfig } from './localization.js'
import type { Branch, Seed } from '../types.js'

const CONFIG: LocaleConfig = { locales: ['it', 'en', 'pt-BR'], defaultLocale: 'it' }

const COVER: Branch = {
  id: 'br_cover', alias: 'cover', label: 'Cover', type: 'group', fields: [
    { id: 'br_image', alias: 'image', label: 'Image', type: 'file' },
    { id: 'br_alt', alias: 'alt', label: 'Alt', type: 'text', localized: true },
    { id: 'br_caption', alias: 'caption', label: 'Caption', type: 'text', localized: true },
  ],
}
const GALLERY: Branch = { ...COVER, id: 'br_gallery', alias: 'gallery', label: 'Gallery', type: 'repeater' }
const PLAIN_GROUP: Branch = {
  id: 'br_meta', alias: 'meta', label: 'Meta', type: 'group',
  fields: [{ id: 'br_note', alias: 'note', label: 'Note', type: 'text' }],
}
const COMPOSITE_SEED: Pick<Seed, 'branches'> = { branches: [COVER, GALLERY, PLAIN_GROUP] }

describe('hasLocalizedSubFields', () => {
  it.each([
    ['true', 'a group with a localized sub-field', COVER, true],
    ['true', 'a repeater with a localized sub-field', GALLERY, true],
    ['false', 'a group without one', PLAIN_GROUP, false],
  ])('is %s for %s', (_expected, _label, branch, expected) => {
    const results = [hasLocalizedSubFields(branch), carriesLocalizedContent(branch)]

    expect(results).toEqual([expected, expected])
  })

  it('is false for a text branch carrying a stray fields list', () => {
    const result = hasLocalizedSubFields({ type: 'text', fields: COVER.fields })

    expect(result).toBe(false)
  })

  it('counts a localized top-level branch as carrying localized content', () => {
    const result = carriesLocalizedContent({ type: 'text', localized: true })

    expect(result).toBe(true)
  })
})

describe('localizedAliasesIn', () => {
  it('lists only localized branches present with a defined value', () => {
    const seed: Pick<Seed, 'branches'> = {
      branches: [
        { id: 'br_title', alias: 'title', label: 'Title', type: 'text', localized: true },
        { id: 'br_code', alias: 'code', label: 'Code', type: 'text' },
        { id: 'br_summary', alias: 'summary', label: 'Summary', type: 'text', localized: true },
      ],
    }

    const aliases = localizedAliasesIn(seed, { title: { en: 'Shoe' }, code: 'X1', summary: undefined })

    expect(aliases).toEqual(['title'])
  })
})

describe('localizedAliasesIn — composites', () => {
  it('lists a group and a repeater with localized sub-fields present in the write', () => {
    const aliases = localizedAliasesIn(COMPOSITE_SEED, { cover: {}, gallery: [], meta: { note: 'x' } })

    expect(aliases).toEqual(['cover', 'gallery'])
  })
})

describe('mergeLocalizedFields', () => {
  const seed: Pick<Seed, 'branches'> = {
    branches: [
      { id: 'br_title', alias: 'title', label: 'Title', type: 'text', localized: true },
      { id: 'br_code', alias: 'code', label: 'Code', type: 'text' },
    ],
  }

  it('merges localized aliases and passes other keys through', () => {
    const merged = mergeLocalizedFields(
      seed,
      { title: { it: 'Scarpa' }, code: 'X0' },
      { title: { en: 'Shoe' }, code: 'X1' },
      CONFIG,
    )

    expect(merged).toEqual({ title: { it: 'Scarpa', en: 'Shoe' }, code: 'X1' })
  })

  it('returns the same object when no config is passed', () => {
    const data = { title: { en: 'Shoe' }, code: 'X1' }

    const merged = mergeLocalizedFields(seed, null, data, undefined)

    expect(merged).toBe(data)
  })
})

describe('mergeLocalizedFields — group', () => {
  const stored = { cover: { image: 'https://x.test/a.png', alt: { it: 'Scarpa', en: 'Shoe' }, caption: { it: 'Rossa' } } }

  it('merges one translation of a sub-field and keeps the others', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { cover: { image: 'https://x.test/a.png', alt: { en: 'Boot' } } }, CONFIG)

    expect(merged.cover).toMatchObject({ alt: { it: 'Scarpa', en: 'Boot' } })
  })

  it('keeps a localized sub-field the write omits', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { cover: { image: 'https://x.test/b.png' } }, CONFIG)

    expect(merged.cover).toEqual({ image: 'https://x.test/b.png', alt: { it: 'Scarpa', en: 'Shoe' }, caption: { it: 'Rossa' } })
  })

  it('keeps a language no longer registered', () => {
    const legacy = { cover: { alt: { it: 'Scarpa', de: 'Schuh' } } }

    const merged = mergeLocalizedFields(COMPOSITE_SEED, legacy, { cover: { alt: { en: 'Shoe' } } }, CONFIG)

    expect(merged.cover).toEqual({ alt: { it: 'Scarpa', de: 'Schuh', en: 'Shoe' } })
  })

  it('removes a non-localized sub-field the write omits', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { cover: { alt: { en: 'Shoe' } } }, CONFIG)

    expect(merged.cover).not.toHaveProperty('image')
  })

  it('removes a sub-field whose last translation is cleared', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { cover: { image: 'https://x.test/a.png', caption: { it: null } } }, CONFIG)

    expect(merged.cover).not.toHaveProperty('caption')
  })

  it('returns null for a null write', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { cover: null }, CONFIG)

    expect(merged.cover).toBeNull()
  })

  it('returns null when the merged group holds no value', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { cover: { alt: null, caption: null } }, CONFIG)

    expect(merged.cover).toBeNull()
  })

  it('reads a stored plain value as the default translation', () => {
    const legacy = { cover: { alt: 'Scarpa' } }

    const merged = mergeLocalizedFields(COMPOSITE_SEED, legacy, { cover: { alt: { en: 'Shoe' } } }, CONFIG)

    expect(merged.cover).toEqual({ alt: { it: 'Scarpa', en: 'Shoe' } })
  })
})

describe('mergeLocalizedFields — repeater', () => {
  const stored = {
    gallery: [
      { _id: 'a', alt: { it: 'Uno', en: 'One', de: 'Eins' } },
      { _id: 'b', alt: { it: 'Due', en: 'Two' } },
    ],
  }

  it('merges a row into the stored row with the same _id and keeps the other languages', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { gallery: [{ _id: 'b', alt: { it: 'Secondo' } }] }, CONFIG)

    expect(merged.gallery).toEqual([{ _id: 'b', alt: { it: 'Secondo', en: 'Two' } }])
  })

  it('follows a row when the order changes, so translations are never swapped', () => {
    const merged = mergeLocalizedFields(
      COMPOSITE_SEED,
      stored,
      { gallery: [{ _id: 'b', alt: { it: 'Due' } }, { _id: 'a', alt: { it: 'Uno' } }] },
      CONFIG,
    )

    expect(merged.gallery).toEqual([
      { _id: 'b', alt: { it: 'Due', en: 'Two' } },
      { _id: 'a', alt: { it: 'Uno', en: 'One', de: 'Eins' } },
    ])
  })

  it('drops a stored row the write does not contain', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { gallery: [{ _id: 'a' }] }, CONFIG)

    expect(merged.gallery).toHaveLength(1)
  })

  it('inherits no translation for an unknown _id', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { gallery: [{ _id: 'new', alt: { it: 'Tre' } }] }, CONFIG)

    expect(merged.gallery).toEqual([{ _id: 'new', alt: { it: 'Tre' } }])
  })

  it('keeps a language no longer registered inside a row', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { gallery: [{ _id: 'a', alt: { en: 'First' } }] }, CONFIG)

    expect(merged.gallery).toEqual([{ _id: 'a', alt: { it: 'Uno', en: 'First', de: 'Eins' } }])
  })

  it('removes a sub-field without translations from the row and keeps its _id', () => {
    const merged = mergeLocalizedFields(COMPOSITE_SEED, stored, { gallery: [{ _id: 'b', alt: null }] }, CONFIG)

    expect(merged.gallery).toEqual([{ _id: 'b' }])
  })

  it('compacts group and row dictionaries on create and removes sub-fields without translations', () => {
    const merged = mergeLocalizedFields(
      COMPOSITE_SEED,
      null,
      { cover: { alt: { it: 'Uno', en: null }, caption: { it: null } }, gallery: [{ _id: 'a', alt: { it: null } }] },
      CONFIG,
    )

    expect(merged).toEqual({ cover: { alt: { it: 'Uno' } }, gallery: [{ _id: 'a' }] })
  })
})

describe('resolveLocalizedFields', () => {
  it('resolves localized fields to the default locale and leaves others untouched', () => {
    const seed: Pick<Seed, 'branches'> = {
      branches: [
        { id: 'br_title', alias: 'title', label: 'Title', type: 'text', localized: true },
        { id: 'br_code', alias: 'code', label: 'Code', type: 'text' },
      ],
    }

    const resolved = resolveLocalizedFields(seed, { title: { it: 'Scarpa', en: 'Shoe' }, code: 'X1' }, CONFIG)

    expect(resolved).toEqual({ title: 'Scarpa', code: 'X1' })
  })
})

describe('resolveLocalizedFields — composites', () => {
  const data = {
    cover: { image: 'https://x.test/a.png', alt: { it: 'Scarpa', en: 'Shoe' } },
    gallery: [{ _id: 'a', alt: { it: 'Uno', en: 'One' } }, { _id: 'b', alt: { it: 'Due' } }],
  }

  it('flattens the sub-fields of a group into the requested language', () => {
    const resolved = resolveLocalizedFields(COMPOSITE_SEED, data, CONFIG, 'en')

    expect(resolved.cover).toEqual({ image: 'https://x.test/a.png', alt: 'Shoe' })
  })

  it('falls back to the default language when the translation is missing', () => {
    const resolved = resolveLocalizedFields(COMPOSITE_SEED, { cover: { alt: { it: 'Scarpa' } } }, CONFIG, 'en')

    expect(resolved.cover).toEqual({ alt: 'Scarpa' })
  })

  it('flattens every row of a repeater', () => {
    const resolved = resolveLocalizedFields(COMPOSITE_SEED, data, CONFIG, 'en')

    expect(resolved.gallery).toEqual([{ _id: 'a', alt: 'One' }, { _id: 'b', alt: 'Due' }])
  })

  it('leaves an absent group null', () => {
    const resolved = resolveLocalizedFields(COMPOSITE_SEED, { cover: null }, CONFIG, 'en')

    expect(resolved.cover).toBeNull()
  })

  it('does not mutate the source value', () => {
    const source = structuredClone(data)

    resolveLocalizedFields(COMPOSITE_SEED, source, CONFIG, 'en')

    expect(source).toEqual(data)
  })
})

describe('asLocaleDictionaries', () => {
  it('expands localized fields and leaves others untouched', () => {
    const seed: Pick<Seed, 'branches'> = {
      branches: [
        { id: 'br_title', alias: 'title', label: 'Title', type: 'text', localized: true },
        { id: 'br_code', alias: 'code', label: 'Code', type: 'text' },
      ],
    }

    const expanded = asLocaleDictionaries(seed, { title: 'Legacy', code: 'X1' }, CONFIG)

    expect(expanded).toEqual({ title: { it: 'Legacy' }, code: 'X1' })
  })
})

describe('asLocaleDictionaries — composites', () => {
  it('returns whole dictionaries inside group and repeater, wrapping a plain value under the default language', () => {
    const data = { cover: { alt: { it: 'Scarpa', en: 'Shoe' } }, gallery: [{ _id: 'a', alt: 'Uno' }] }

    const expanded = asLocaleDictionaries(COMPOSITE_SEED, data, CONFIG)

    expect(expanded).toEqual({ cover: { alt: { it: 'Scarpa', en: 'Shoe' } }, gallery: [{ _id: 'a', alt: { it: 'Uno' } }] })
  })
})
