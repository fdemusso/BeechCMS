// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import type { Branch, Seed } from '../engine/types.js'
import { defineSeed } from '../engine/seeds/define-seed.js'
import {
  kanbanViewConfigSchema,
  kanbanCardConfigSchema,
  validateLayoutAgainstSeed,
  validateCardConfigAgainstSeed,
  isImageMediaBranch,
  coverImageField,
  coverImageValue,
  generateDefaultLayout,
  formLayoutSchema,
  reconcileLayoutWithSeed,
  METADATA_SLOT_CAP,
  type LayoutField,
} from './seed-layout.js'

describe('kanbanViewConfigSchema', () => {
  it('accepts a valid config', () => {
    const result = kanbanViewConfigSchema.safeParse({
      axisBranchId: 'br_01',
      sort: { branchId: 'br_02', dir: 'ASC' },
      hiddenColumnValues: ['x'],
      collapsedColumnValues: ['y'],
    })
    expect(result.success).toBe(true)
  })

  it('accepts null axisBranchId and null sort', () => {
    const result = kanbanViewConfigSchema.safeParse({ axisBranchId: null, sort: null })
    expect(result.success).toBe(true)
  })

  it('accepts missing optional fields', () => {
    const result = kanbanViewConfigSchema.safeParse({ axisBranchId: 'br_01', sort: null })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.hiddenColumnValues).toBeUndefined()
      expect(result.data.collapsedColumnValues).toBeUndefined()
    }
  })

  it('accepts the card display options and keeps them in the parsed data', () => {
    const result = kanbanViewConfigSchema.safeParse({
      axisBranchId: 'br_01',
      sort: null,
      colorColumns: false,
      cardSize: 'compact',
      wrapTitle: false,
      showFieldLabels: false,
    })

    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data).toMatchObject({ colorColumns: false, cardSize: 'compact', wrapTitle: false, showFieldLabels: false })
    }
  })

  it('rejects an unknown cardSize', () => {
    const result = kanbanViewConfigSchema.safeParse({ axisBranchId: null, sort: null, cardSize: 'huge' })

    expect(result.success).toBe(false)
  })

  it('rejects invalid sort dir', () => {
    const result = kanbanViewConfigSchema.safeParse({
      axisBranchId: null,
      sort: { branchId: 'br_01', dir: 'INVALID' },
    })
    expect(result.success).toBe(false)
  })

  it('rejects missing required fields', () => {
    expect(kanbanViewConfigSchema.safeParse({}).success).toBe(false)
    expect(kanbanViewConfigSchema.safeParse({ axisBranchId: 'br_01' }).success).toBe(false)
  })
})

describe('kanbanCardConfigSchema', () => {
  it('accepts a card whose slots reference Branch IDs', () => {
    const result = kanbanCardConfigSchema.safeParse({
      version: 1, header: { branchId: 'br_01' }, subtitle: { branchId: 'br_02' }, metadata: [],
    })

    expect(result.success).toBe(true)
  })

  it('rejects a slot that references an alias instead of a Branch ID', () => {
    const result = kanbanCardConfigSchema.safeParse({
      version: 1, header: { branchId: 'not-a-branch-id' }, metadata: [],
    })

    expect(result.success).toBe(false)
  })
})

describe('validateCardConfigAgainstSeed', () => {
  const mockSeed = {
    slug: 'tasks',
    label: 'Tasks',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', type: 'text', label: 'Title' },
      { id: 'br_02', alias: 'status', type: 'text', label: 'Status' },
      { id: 'br_03', alias: 'body', type: 'richtext', label: 'Body' },
      { id: 'br_04', alias: 'data', type: 'json', label: 'Data' },
      { id: 'br_05', alias: 'items', type: 'repeater', label: 'Items' },
      { id: 'br_06', alias: 'due', type: 'date', label: 'Due' },
      { id: 'br_07', alias: 'count', type: 'number', label: 'Count' },
      { id: 'br_08', alias: 'done', type: 'boolean', label: 'Done' },
      { id: 'br_09', alias: 'file', type: 'file', label: 'File' },
    ],
  } as any

  describe('mediaImageOnly', () => {
    const mediaSeed = {
      ...mockSeed,
      branches: [
        ...mockSeed.branches,
        { id: 'br_10', alias: 'cover', type: 'file', label: 'Cover', fileOptions: { accept: 'image' } },
        { id: 'br_11', alias: 'photos', type: 'file', label: 'Photos', multiple: true, fileOptions: { accept: 'image' } },
        { id: 'br_12', alias: 'pdf', type: 'file', label: 'PDF', fileOptions: { accept: 'document' } },
      ],
    } as any

    it('keeps a single image file as media', () => {
      const result = validateCardConfigAgainstSeed(
        { version: 1, media: { branchId: 'br_10' }, metadata: [] }, mediaSeed, { mediaImageOnly: true },
      )
      expect(result.cleaned.media?.branchId).toBe('br_10')
    })

    it.each(['br_01', 'br_09', 'br_11', 'br_12'])('drops %s as media', (branchId) => {
      const result = validateCardConfigAgainstSeed(
        { version: 1, media: { branchId }, metadata: [] }, mediaSeed, { mediaImageOnly: true },
      )
      expect(result.cleaned.media).toBeNull()
    })

    it('does not restrict media without the option (kanban)', () => {
      const result = validateCardConfigAgainstSeed(
        { version: 1, media: { branchId: 'br_01' }, metadata: [] }, mediaSeed,
      )
      expect(result.cleaned.media?.branchId).toBe('br_01')
    })

    it('isImageMediaBranch matches only a single image file', () => {
      expect(mediaSeed.branches.filter(isImageMediaBranch).map((b: any) => b.id)).toEqual(['br_10'])
    })
  })

  it('strips a branchId absent from seed', () => {
    const result = validateCardConfigAgainstSeed(
      { version: 1, header: { branchId: 'br_99' }, metadata: [] },
      mockSeed,
    )
    expect(result.ok).toBe(true)
    expect(result.cleaned.header).toBeNull()
  })

  it('strips richtext branch from all slots', () => {
    const result = validateCardConfigAgainstSeed(
      { version: 1, header: { branchId: 'br_03' }, subtitle: { branchId: 'br_01' }, metadata: [] },
      mockSeed,
    )
    expect(result.ok).toBe(true)
    expect(result.cleaned.header).toBeNull()
    expect(result.cleaned.subtitle?.branchId).toBe('br_01')
  })

  it('strips json branch', () => {
    const result = validateCardConfigAgainstSeed(
      { version: 1, header: { branchId: 'br_04' }, metadata: [] },
      mockSeed,
    )
    expect(result.cleaned.header).toBeNull()
  })

  it('strips repeater branch', () => {
    const result = validateCardConfigAgainstSeed(
      { version: 1, header: { branchId: 'br_05' }, metadata: [] },
      mockSeed,
    )
    expect(result.cleaned.header).toBeNull()
  })

  it('strips system alias branch', () => {
    const result = validateCardConfigAgainstSeed(
      { version: 1, header: { branchId: 'br_02' }, metadata: [] },
      mockSeed,
    )
    // br_02 alias is 'status' which is a SYSTEM_ALIAS
    expect(result.cleaned.header).toBeNull()
  })

  it('truncates metadata beyond METADATA_SLOT_CAP and reports error', () => {
    const metadata = ['br_01', 'br_06', 'br_07', 'br_08', 'br_09', 'br_03', 'br_05']
      .slice(0, METADATA_SLOT_CAP + 1)
      .map((id) => ({ branchId: id }))
    // Use only eligible branches so truncation is due to cap not eligibility
    const capMetadata = [
      { branchId: 'br_01' }, { branchId: 'br_06' }, { branchId: 'br_07' },
      { branchId: 'br_08' }, { branchId: 'br_09' },
    ]
    // Add 2 more eligible-ish (non-system, non-forbidden) — but we only have br_01..br_09
    // br_02 is system alias, br_03 richtext, br_04 json, br_05 repeater
    // So max eligible for metadata from this seed: br_01, br_06, br_07, br_08, br_09 = 5, under cap
    // To test cap, build a seed with 7 eligible branches
    const bigSeed = {
      ...mockSeed,
      branches: Array.from({ length: 8 }, (_, i) => ({
        id: `br_${String(i + 1).padStart(2, '0')}`,
        alias: `field${i + 1}`,
        type: 'text',
        label: `Field ${i + 1}`,
      })),
    }
    const overCapMetadata = bigSeed.branches.map((b: { id: string }) => ({ branchId: b.id }))
    const result = validateCardConfigAgainstSeed(
      { version: 1, metadata: overCapMetadata },
      bigSeed,
    )
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected ok: false')
    expect(result.cleaned.metadata).toHaveLength(METADATA_SLOT_CAP)
    expect(result.errors.some((e: string) => e.includes('cap'))).toBe(true)
  })

  it('rejects same branch in two slots with error', () => {
    const result = validateCardConfigAgainstSeed(
      { version: 1, header: { branchId: 'br_01' }, subtitle: { branchId: 'br_01' }, metadata: [] },
      mockSeed,
    )
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected ok: false')
    expect(result.errors.some((e) => e.includes('br_01'))).toBe(true)
    expect(result.cleaned.header?.branchId).toBe('br_01')
    expect(result.cleaned.subtitle).toBeNull()
  })

  it('returns ok:true for valid config', () => {
    const result = validateCardConfigAgainstSeed(
      { version: 1, header: { branchId: 'br_01' }, metadata: [{ branchId: 'br_06' }] },
      mockSeed,
    )
    expect(result.ok).toBe(true)
  })
})

describe('validateLayoutAgainstSeed', () => {
  const mockSeed = {
    slug: 'tasks',
    label: 'Tasks',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', type: 'text', label: 'Title' },
      { id: 'br_02', alias: 'description', type: 'richtext', label: 'Description' }
    ]
  } as any

  it('validates a correct form layout', () => {
    const validLayout = {
      version: 1,
      tabs: [
        {
          id: 'tab-1',
          label: 'Info',
          sections: [
            {
              id: 'sec-1',
              columns: [
                {
                  id: 'col-1',
                  fields: [{ branchId: 'br_01' }]
                }
              ]
            }
          ]
        }
      ]
    } as any

    const result = validateLayoutAgainstSeed(validLayout, mockSeed)
    expect(result.ok).toBe(true)
    expect(result.cleaned.tabs[0].sections[0].columns[0].fields).toHaveLength(1)
  })

  it('gracefully handles empty layout and returns generated default layout', () => {
    const emptyLayout = {} as any
    const result = validateLayoutAgainstSeed(emptyLayout, mockSeed)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected ok: false')
    expect(result.errors[0]).toContain('Invalid layout structure')
    expect(result.cleaned.tabs).toBeDefined()
    expect(result.cleaned.tabs.length).toBeGreaterThan(0)
  })

  it('gracefully handles missing tab fields or columns', () => {
    const corruptLayout = {
      version: 1,
      tabs: [
        {
          id: 'tab-1',
          label: 'Info'
          // missing sections
        }
      ]
    } as any
    const result = validateLayoutAgainstSeed(corruptLayout, mockSeed)
    expect(result.ok).toBe(true) // will filter down cleanly using default empty arrays
    expect(result.cleaned.tabs[0].sections).toEqual([])
  })

  it('validates a correct form layout containing a single-column dedicated json branch section', () => {
    const seedWithJson = {
      slug: 'configs',
      label: 'Configs',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', type: 'text', label: 'Title' },
        { id: 'br_02', alias: 'settings', type: 'json', label: 'Settings' },
      ],
    } as any

    const layout = {
      version: 1,
      tabs: [
        {
          id: 'tab-1',
          label: 'Data',
          sections: [
            {
              id: 'sec-1',
              columns: [{ id: 'col-1', fields: [{ branchId: 'br_01' }] }],
            },
            {
              id: 'sec-2',
              columns: [{ id: 'col-2', fields: [{ branchId: 'br_02' }] }],
            },
          ],
        },
      ],
    } as any

    const result = validateLayoutAgainstSeed(layout, seedWithJson)
    expect(result.ok).toBe(true)
    expect(result.cleaned.tabs[0].sections).toHaveLength(2)
  })

  it('rejects a json branch sharing a section with another branch', () => {
    const seedWithJson = {
      slug: 'configs',
      label: 'Configs',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', type: 'text', label: 'Title' },
        { id: 'br_02', alias: 'settings', type: 'json', label: 'Settings' },
      ],
    } as any

    const layout = {
      version: 1,
      tabs: [
        {
          id: 'tab-1',
          label: 'Data',
          sections: [
            {
              id: 'sec-1',
              columns: [
                { id: 'col-1', fields: [{ branchId: 'br_01' }, { branchId: 'br_02' }] },
              ],
            },
          ],
        },
      ],
    } as any

    const result = validateLayoutAgainstSeed(layout, seedWithJson)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected ok: false')
    expect(result.errors.some((e: string) => e.includes('must occupy a dedicated section'))).toBe(true)
  })

  it('rejects a json branch section with multiple columns', () => {
    const seedWithJson = {
      slug: 'configs',
      label: 'Configs',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_02', alias: 'settings', type: 'json', label: 'Settings' },
      ],
    } as any

    const layout = {
      version: 1,
      tabs: [
        {
          id: 'tab-1',
          label: 'Data',
          sections: [
            {
              id: 'sec-1',
              columns: [
                { id: 'col-1', fields: [{ branchId: 'br_02' }] },
                { id: 'col-2', fields: [] },
              ],
            },
          ],
        },
      ],
    } as any

    const result = validateLayoutAgainstSeed(layout, seedWithJson)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected ok: false')
    expect(result.errors.some((e: string) => e.includes('must occupy a single-column section'))).toBe(true)
  })
})

// @beechcms/testing depends on @beechcms/core, so core suites cannot import the canonical
// seeds; this seed mirrors canonical `posts`' branch types for the cover-image rule.
const COVER_SEED = defineSeed({
  slug: 'posts',
  label: 'Post',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'body', label: 'Body', type: 'richtext' },
    { id: 'br_03', alias: 'views', label: 'Views', type: 'number' },
    { id: 'br_04', alias: 'image', label: 'Image', type: 'file', fileOptions: { accept: 'image' } },
  ],
})

function makeIdCounter(): () => string {
  let n = 0
  return () => `id-${++n}`
}

function flattenFieldIds(sections: { columns: { fields: LayoutField[] }[] }[]): string[] {
  return sections.flatMap((s) => s.columns.flatMap((c) => c.fields.map((f) => f.branchId)))
}

describe('validateLayoutAgainstSeed — hidden branches', () => {
  const seed = {
    slug: 'tasks',
    label: 'Tasks',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', type: 'text', label: 'Title' },
      { id: 'br_02', alias: 'secret', type: 'text', label: 'Secret', policies: { visibility: 'hidden' } },
    ],
  } as any

  it('strips a hidden branch placed in the layout', () => {
    const layout = {
      version: 1,
      tabs: [{ id: 't', label: 'Data', sections: [{ id: 's', columns: [{ id: 'c', fields: [{ branchId: 'br_01' }, { branchId: 'br_02' }] }] }] }],
    } as any

    const result = validateLayoutAgainstSeed(layout, seed)

    expect(result.cleaned.tabs[0].sections[0].columns[0].fields).toEqual([{ branchId: 'br_01' }])
  })
})

describe('generateDefaultLayout', () => {
  it('generates a dedicated single-column full-width section for json branches', () => {
    const seedWithJson = {
      slug: 'configs',
      label: 'Configs',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_01', alias: 'title', type: 'text', label: 'Title' },
        { id: 'br_02', alias: 'settings', type: 'json', label: 'Settings' },
        { id: 'br_03', alias: 'notes', type: 'text', label: 'Notes' },
      ],
    } as any

    const layout = generateDefaultLayout(seedWithJson)
    const dataTab = layout.tabs[0]
    expect(dataTab).toBeDefined()

    // br_02 should be in its own dedicated section with 1 column
    const jsonSection = dataTab.sections.find((s) =>
      s.columns.some((c) => c.fields.some((f) => f.branchId === 'br_02'))
    )
    expect(jsonSection).toBeDefined()
    expect(jsonSection?.columns).toHaveLength(1)
    expect(jsonSection?.columns[0].fields).toHaveLength(1)
    expect(jsonSection?.columns[0].fields[0].branchId).toBe('br_02')
  })

  it('places a single image file branch alone in the first section of the Data tab', () => {
    const layout = generateDefaultLayout(COVER_SEED, { newId: makeIdCounter() })
    const dataTab = layout.tabs[0]
    const coverSection = dataTab.sections[0]

    expect(coverSection.columns).toHaveLength(1)
    expect(coverSection.columns[0].fields).toHaveLength(1)
    expect(coverSection.columns[0].fields[0].branchId).toBe('br_04')
    expect(coverSection.hideLabel).toBe(true)
  })

  it('keeps every other main branch after the cover section, in seed order', () => {
    const layout = generateDefaultLayout(COVER_SEED, { newId: makeIdCounter() })
    const dataTab = layout.tabs[0]

    expect(flattenFieldIds(dataTab.sections.slice(1))).toEqual(['br_01', 'br_02', 'br_03'])
  })

  it('does not lift a file branch without accept \'image\'', () => {
    const seed = {
      ...COVER_SEED,
      branches: COVER_SEED.branches.map((b) => (b.id === 'br_04' ? { ...b, fileOptions: undefined } : b)),
    }

    const layout = generateDefaultLayout(seed, { newId: makeIdCounter() })
    const dataTab = layout.tabs[0]

    expect(dataTab.sections[0].columns.flatMap((c) => c.fields.map((f) => f.branchId))).not.toContain('br_04')
    const imageSection = dataTab.sections.find((s) => s.columns.some((c) => c.fields.some((f) => f.branchId === 'br_04')))
    expect(imageSection?.columns.length).toBeGreaterThan(1)
  })

  it('leaves the layout unchanged when two image file branches exist', () => {
    const seed = defineSeed({
      ...COVER_SEED,
      branches: [
        ...COVER_SEED.branches,
        { id: 'br_05', alias: 'image2', label: 'Image 2', type: 'file', fileOptions: { accept: 'image' } },
      ],
    })

    const layout = generateDefaultLayout(seed, { newId: makeIdCounter() })
    const dataTab = layout.tabs[0]

    expect(dataTab.sections[0].columns.flatMap((c) => c.fields.map((f) => f.branchId))).not.toContain('br_04')
    const packedSection = dataTab.sections.find((s) => s.columns.some((c) => c.fields.some((f) => f.branchId === 'br_04')))
    expect(packedSection?.columns.some((c) => c.fields.some((f) => f.branchId === 'br_05'))).toBe(true)
  })

  it('does not treat a gallery file branch as a cover', () => {
    const seed = {
      ...COVER_SEED,
      branches: COVER_SEED.branches.map((b) => (b.id === 'br_04' ? { ...b, multiple: true } : b)),
    }

    const layout = generateDefaultLayout(seed, { newId: makeIdCounter() })
    const dataTab = layout.tabs[0]

    expect(dataTab.sections[0].columns.flatMap((c) => c.fields.map((f) => f.branchId))).not.toContain('br_04')
    const gallerySection = dataTab.sections.find((s) => s.columns.some((c) => c.fields.some((f) => f.branchId === 'br_04')))
    expect(gallerySection?.columns).toHaveLength(1)
    expect(gallerySection?.hideLabel).toBe(true)
  })

  it('does not add an empty placeholder section when the cover is the only main branch', () => {
    const seed = {
      ...COVER_SEED,
      branches: COVER_SEED.branches.filter((b) => b.id === 'br_04'),
    }

    const layout = generateDefaultLayout(seed, { newId: makeIdCounter() })

    expect(layout.tabs[0].sections).toHaveLength(1)
  })

  it('leaves an SEO image branch in the SEO tab', () => {
    const seed = {
      ...COVER_SEED,
      branches: COVER_SEED.branches.map((b) => (b.id === 'br_04' ? { ...b, alias: 'meta_image' } : b)),
    }

    const layout = generateDefaultLayout(seed, { newId: makeIdCounter() })
    const [dataTab, seoTab] = layout.tabs

    expect(flattenFieldIds(dataTab.sections)).not.toContain('br_04')
    expect(flattenFieldIds(seoTab.sections)).toContain('br_04')
  })

  it('produces a layout that validateLayoutAgainstSeed accepts', () => {
    const layout = generateDefaultLayout(COVER_SEED, { newId: makeIdCounter() })

    expect(validateLayoutAgainstSeed(layout, COVER_SEED).ok).toBe(true)
  })

  it('is deterministic for the same seed and id sequence', () => {
    const first = generateDefaultLayout(COVER_SEED, { newId: makeIdCounter() })
    const second = generateDefaultLayout(COVER_SEED, { newId: makeIdCounter() })

    expect(first).toEqual(second)
  })
})


describe('formLayoutSchema bounds', () => {
  const section = (id: string) => ({ id, columns: [{ id: `${id}-c`, fields: [] }] })
  const layoutWith = (sections: unknown[], tabId = 'tab') => ({
    version: 1,
    tabs: [{ id: tabId, label: 'Data', sections }],
  })

  it('accepts a layout at the per-tab section cap', () => {
    const sections = Array.from({ length: 50 }, (_, i) => section(`s${i}`))

    expect(formLayoutSchema.safeParse(layoutWith(sections)).success).toBe(true)
  })

  it('rejects more sections per tab than the cap', () => {
    const sections = Array.from({ length: 51 }, (_, i) => section(`s${i}`))

    expect(formLayoutSchema.safeParse(layoutWith(sections)).success).toBe(false)
  })

  it('rejects more fields per column than the cap', () => {
    const fields = Array.from({ length: 101 }, (_, i) => ({ branchId: `br_${i}` }))
    const sections = [{ id: 's', columns: [{ id: 'c', fields }] }]

    expect(formLayoutSchema.safeParse(layoutWith(sections)).success).toBe(false)
  })

  it('rejects an id longer than the cap', () => {
    expect(formLayoutSchema.safeParse(layoutWith([section('s')], 'x'.repeat(65))).success).toBe(false)
  })

  it('accepts a section label at the cap and rejects one beyond it', () => {
    const labelled = (label: string) => layoutWith([{ ...section('s'), label }])

    expect(formLayoutSchema.safeParse(labelled('x'.repeat(50))).success).toBe(true)
    expect(formLayoutSchema.safeParse(labelled('x'.repeat(51))).success).toBe(false)
  })

  it('accepts a tab label at the cap and rejects one beyond it', () => {
    const tabbed = (label: string) => ({ version: 1, tabs: [{ id: 't', label, sections: [section('s')] }] })

    expect(formLayoutSchema.safeParse(tabbed('x'.repeat(15))).success).toBe(true)
    expect(formLayoutSchema.safeParse(tabbed('x'.repeat(16))).success).toBe(false)
  })

  it('trims labels before measuring and storing them', () => {
    const result = formLayoutSchema.safeParse({
      version: 1,
      tabs: [{ id: 't', label: `  ${'x'.repeat(15)}  `, sections: [{ ...section('s'), label: '  Intro  ' }] }],
    })

    expect(result.success && [result.data.tabs[0].label, result.data.tabs[0].sections[0].label]).toEqual([
      'x'.repeat(15),
      'Intro',
    ])
  })

  it('rejects a label containing control characters', () => {
    const labelled = (label: string) => layoutWith([{ ...section('s'), label }])

    expect(formLayoutSchema.safeParse(labelled('line\nbreak')).success).toBe(false)
    expect(formLayoutSchema.safeParse(labelled('nul\u0000')).success).toBe(false)
  })

  it('rejects a tab label that is empty once trimmed', () => {
    expect(formLayoutSchema.safeParse({ version: 1, tabs: [{ id: 't', label: '   ', sections: [section('s')] }] }).success).toBe(false)
  })

  describe('id uniqueness', () => {
    const tab = (id: string, sections: unknown[]) => ({ id, label: id, sections })

    it('rejects two tabs sharing an id', () => {
      const layout = { version: 1, tabs: [tab('a', [section('s1')]), tab('a', [section('s2')])] }

      expect(formLayoutSchema.safeParse(layout).success).toBe(false)
    })

    it('rejects two sections sharing an id, even across tabs', () => {
      const layout = { version: 1, tabs: [tab('a', [section('s')]), tab('b', [section('s')])] }

      expect(formLayoutSchema.safeParse(layout).success).toBe(false)
    })

    it('rejects two columns sharing an id', () => {
      const sections = [{ id: 's', columns: [{ id: 'c', fields: [] }, { id: 'c', fields: [] }] }]

      expect(formLayoutSchema.safeParse(layoutWith(sections)).success).toBe(false)
    })

    it('accepts a layout whose ids are all distinct', () => {
      const layout = { version: 1, tabs: [tab('a', [section('s1')]), tab('b', [section('s2')])] }

      expect(formLayoutSchema.safeParse(layout).success).toBe(true)
    })
  })

  describe('id uniqueness', () => {
    const tab = (id: string, sections: unknown[]) => ({ id, label: id, sections })

    it('rejects two tabs sharing an id', () => {
      const layout = { version: 1, tabs: [tab('a', [section('s1')]), tab('a', [section('s2')])] }

      expect(formLayoutSchema.safeParse(layout).success).toBe(false)
    })

    it('rejects two sections sharing an id, even across tabs', () => {
      const layout = { version: 1, tabs: [tab('a', [section('s')]), tab('b', [section('s')])] }

      expect(formLayoutSchema.safeParse(layout).success).toBe(false)
    })

    it('rejects two columns sharing an id', () => {
      const sections = [{ id: 's', columns: [{ id: 'c', fields: [] }, { id: 'c', fields: [] }] }]

      expect(formLayoutSchema.safeParse(layoutWith(sections)).success).toBe(false)
    })

    it('accepts a layout whose ids are all distinct', () => {
      const layout = { version: 1, tabs: [tab('a', [section('s1')]), tab('b', [section('s2')])] }

      expect(formLayoutSchema.safeParse(layout).success).toBe(true)
    })
  })
})

describe('reconcileLayoutWithSeed', () => {
  const seed = defineSeed({
    slug: 'posts',
    label: 'Post',
    labelPlural: 'Posts',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_1', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_2', alias: 'body', label: 'Body', type: 'richtext' },
      { id: 'br_3', alias: 'subtitle', label: 'Subtitle', type: 'text' },
    ],
  })
  const field = (branchId: string): LayoutField => ({ branchId })
  const placedIds = (layout: ReturnType<typeof generateDefaultLayout>): string[] =>
    layout.tabs.flatMap((t) => t.sections.flatMap((s) => s.columns.flatMap((c) => c.fields.map((f) => f.branchId))))

  it('returns a valid complete layout unchanged', () => {
    const layout = generateDefaultLayout(seed)

    expect(reconcileLayoutWithSeed(layout, seed)).toEqual(layout)
  })

  it('appends unplaced layoutable branches as trailing sections of the first tab', () => {
    const stored = {
      version: 1 as const,
      tabs: [
        { id: 't1', label: 'Data', sections: [{ id: 's1', columns: [{ id: 'c1', fields: [field('br_1')] }] }] },
        { id: 't2', label: 'Other', sections: [{ id: 's2', columns: [{ id: 'c2', fields: [] }] }] },
      ],
    }

    const result = reconcileLayoutWithSeed(stored, seed)

    expect(placedIds(result).sort()).toEqual(['br_1', 'br_2', 'br_3'])
    expect(result.tabs[0].sections[0]).toEqual(stored.tabs[0].sections[0])
    expect(result.tabs[1]).toEqual(stored.tabs[1])
    expect(validateLayoutAgainstSeed(result, seed).ok).toBe(true)
  })

  it('falls back to the default layout when the stored one breaks the full-width rules', () => {
    const stored = {
      version: 1 as const,
      tabs: [
        {
          id: 't1',
          label: 'Data',
          sections: [{ id: 's1', columns: [{ id: 'c1', fields: [field('br_1')] }, { id: 'c2', fields: [field('br_2')] }] }],
        },
      ],
    }

    const result = reconcileLayoutWithSeed(stored, seed)

    expect(validateLayoutAgainstSeed(result, seed).ok).toBe(true)
    expect(placedIds(result).sort()).toEqual(['br_1', 'br_2', 'br_3'])

  })
})

// Core cannot depend on @beechcms/testing, so this repeats the branches of the canonical `posts` these rules read.
const posts: Seed = {
  slug: 'posts',
  label: 'Post',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'body', label: 'Body', type: 'richtext' },
    { id: 'br_03', alias: 'internal_note', label: 'Internal Note', type: 'text' },
    { id: 'br_06', alias: 'image', label: 'Featured Image', type: 'file', fileOptions: { accept: 'image' } },
    {
      id: 'br_12', alias: 'cover', label: 'Cover', type: 'group',
      fields: [
        { id: 'br_12a', alias: 'image', label: 'Image', type: 'file', fileOptions: { accept: 'image' } },
        { id: 'br_12b', alias: 'alt', label: 'Alt text', type: 'text' },
        { id: 'br_12c', alias: 'caption', label: 'Caption', type: 'text' },
      ],
    },
    {
      id: 'br_13', alias: 'gallery', label: 'Gallery', type: 'repeater',
      fields: [
        { id: 'br_13a', alias: 'image', label: 'Image', type: 'file', fileOptions: { accept: 'image' } },
        { id: 'br_13b', alias: 'alt', label: 'Alt text', type: 'text' },
      ],
    },
  ],
}

function postsBranch(id: string): Branch {
  return posts.branches.find((branch) => branch.id === id)!
}

/** `posts` with some branches patched, and without those listed in `without`. */
function postsWith(patches: Record<string, Partial<Branch>>, without: string[] = []): Seed {
  return {
    ...posts,
    branches: posts.branches
      .filter((branch) => !without.includes(branch.id))
      .map((branch) => ({ ...branch, ...patches[branch.id] })),
  }
}

const cover = postsBranch('br_12')
const coverImage = cover.fields![0]!
const coverWithImageLast: Branch[] = [...cover.fields!.slice(1), coverImage]
const coverWithoutImage: Branch[] = cover.fields!.slice(1)

describe('coverImageField', () => {
  it('returns the branch itself for a single image file', () => {
    const image = postsBranch('br_06')

    const field = coverImageField(image)

    expect(field).toBe(image)
  })

  it('returns the image sub-field of a group, wherever it is declared', () => {
    const field = coverImageField({ ...cover, fields: coverWithImageLast })

    expect(field?.id).toBe('br_12a')
  })

  it('returns null for a group without an image, an asset list and a repeater with an image sub-field', () => {
    const branches: Branch[] = [
      { ...cover, fields: coverWithoutImage },
      { ...postsBranch('br_06'), format: 'asset-list' },
      postsBranch('br_13'),
    ]

    const fields = branches.map(coverImageField)

    expect(fields).toEqual([null, null, null])
  })
})

describe('coverImageValue', () => {
  it('returns a file value unchanged', () => {
    const value = coverImageValue(postsBranch('br_06'), 'https://example.com/a.png')

    expect(value).toBe('https://example.com/a.png')
  })

  it('returns the image held by a group value', () => {
    const value = coverImageValue(cover, { image: 'https://example.com/a.png', alt: 'A' })

    expect(value).toBe('https://example.com/a.png')
  })

  it('returns null when the group value is null or not an object', () => {
    const values = [null, undefined, 'https://example.com/a.png', 3].map((raw) => coverImageValue(cover, raw))

    expect(values).toEqual([null, null, null, null])
  })
})

describe('validateCardConfigAgainstSeed with a group that holds an image', () => {
  const media = { version: 1 as const, media: { branchId: 'br_12' }, metadata: [] }

  it('keeps a group with an image as media with mediaImageOnly', () => {
    const result = validateCardConfigAgainstSeed(media, posts, { mediaImageOnly: true })

    expect(result.cleaned.media).toEqual({ branchId: 'br_12' })
  })

  it('keeps a group with an image as media without mediaImageOnly', () => {
    const result = validateCardConfigAgainstSeed(media, posts)

    expect(result.cleaned.media).toEqual({ branchId: 'br_12' })
  })

  it('drops a group without an image from media, returning null', () => {
    const seed = postsWith({ br_12: { fields: coverWithoutImage } })

    const result = validateCardConfigAgainstSeed(media, seed)

    expect(result.cleaned.media).toBeNull()
  })

  it('drops a hidden group with an image from media, returning null', () => {
    const seed = postsWith({ br_12: { policies: { visibility: 'hidden' } } })

    const result = validateCardConfigAgainstSeed(media, seed)

    expect(result.cleaned.media).toBeNull()
  })

  it('drops a group with an image from header, subtitle and metadata, leaving them empty', () => {
    const config = {
      version: 1 as const,
      header: { branchId: 'br_12' },
      subtitle: { branchId: 'br_12' },
      metadata: [{ branchId: 'br_12' }],
    }

    const result = validateCardConfigAgainstSeed(config, posts)

    expect(result.cleaned).toEqual({ version: 1, media: null, header: null, subtitle: null, metadata: [] })
  })
})

describe('generateDefaultLayout with groups', () => {
  const firstSectionIds = (seed: Seed): string[] =>
    generateDefaultLayout(seed).tabs[0]!.sections[0]!.columns.flatMap((column) => column.fields.map((f) => f.branchId))

  const tabIds = (layout: ReturnType<typeof generateDefaultLayout>, tabIndex: number): string[] =>
    layout.tabs[tabIndex]!.sections.flatMap((section) =>
      section.columns.flatMap((column) => column.fields.map((f) => f.branchId)),
    )

  it('places the only group that starts with an image alone in the first Data section', () => {
    const seed = postsWith({}, ['br_06'])

    const ids = firstSectionIds(seed)

    expect(ids).toEqual(['br_12'])
  })

  it('keeps a group whose image is not its first sub-field in seed order', () => {
    const seed = postsWith({ br_12: { fields: coverWithImageLast } }, ['br_06'])

    const layout = generateDefaultLayout(seed)

    const ids = tabIds(layout, 0)
    expect(ids).toEqual(seed.branches.map((branch) => branch.id))
  })

  it('lifts no cover when an image file and an image group both exist', () => {
    const layout = generateDefaultLayout(posts)

    const ids = tabIds(layout, 0)
    expect(ids).toEqual(posts.branches.map((branch) => branch.id))
  })

  it('places a group aliased seo in the SEO tab', () => {
    const seed = postsWith({ br_12: { alias: 'seo' } })

    const layout = generateDefaultLayout(seed)

    expect(tabIds(layout, 1)).toEqual(['br_12'])
  })

  it('keeps a text field aliased seo in the Data tab', () => {
    const seed = postsWith({ br_03: { alias: 'seo' } })

    const layout = generateDefaultLayout(seed)

    expect(tabIds(layout, 0)).toContain('br_03')
    expect(tabIds(layout, 1)).toEqual([])
  })
})
