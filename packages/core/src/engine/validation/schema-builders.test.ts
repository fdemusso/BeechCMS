import { describe, it, expect } from 'vitest'
import { validateAndSanitizeSeedPayload, isValidContentStatus } from './index.js'
import type { Branch, Seed } from '../types.js'

const CHAOS_SEED: Seed = {
  slug: 'chaos',
  label: 'Chaos',
  displayNameAlias: 'title',
  branches: [
    // text
    { id: 'br_title', alias: 'title',       label: 'Title',       type: 'text', requiredOnCreate: true },
    { id: 'br_subtitle', alias: 'subtitle',    label: 'Subtitle',    type: 'text' },
    // richtext
    { id: 'br_body', alias: 'body',        label: 'Body',        type: 'richtext' },
    // number
    { id: 'br_price', alias: 'price',       label: 'Price',       type: 'number' },
    { id: 'br_qty', alias: 'qty',         label: 'Quantity',    type: 'number', requiredOnCreate: true },
    // boolean
    { id: 'br_active', alias: 'active',      label: 'Active',      type: 'boolean' },
    // date
    { id: 'br_publishedAt', alias: 'publishedAt', label: 'Published',   type: 'date' },
    // file (single)
    { id: 'br_cover', alias: 'cover',       label: 'Cover',       type: 'file' },
    // file (asset-list)
    { id: 'br_gallery', alias: 'gallery',     label: 'Gallery',     type: 'file', multiple: true, format: 'asset-list' },
    // file with fileOptions
    { id: 'br_avatar', alias: 'avatar',      label: 'Avatar',      type: 'file', fileOptions: { accept: 'image' } },
    { id: 'br_manual', alias: 'manual',      label: 'Manual',      type: 'file', fileOptions: { accept: 'document' } },
    { id: 'br_archive', alias: 'archive',     label: 'Archive',     type: 'file', fileOptions: { accept: 'any' } },
    { id: 'br_docs', alias: 'docs',        label: 'Docs',        type: 'file', multiple: true, format: 'asset-list', fileOptions: { accept: 'document' } },
    // json
    { id: 'br_meta', alias: 'meta',        label: 'Meta',        type: 'json' },
    // tags
    { id: 'br_tags', alias: 'tags',        label: 'Tags',        type: 'tags' },
  ],
}

function validBase(): Record<string, unknown> {
  return {
    title: 'Valid Title',
    qty: 1,
  }
}

function safeValidate(
  payload: Record<string, unknown>,
  opts?: Parameters<typeof validateAndSanitizeSeedPayload>[2],
) {
  let result: ReturnType<typeof validateAndSanitizeSeedPayload>
  expect(() => {
    result = validateAndSanitizeSeedPayload(CHAOS_SEED, payload, opts)
  }).not.toThrow()
  expect(result!).toHaveProperty('data')
  expect(result!).toHaveProperty('details')
  expect(result!).toHaveProperty('unknownAliases')
  expect(result!).toHaveProperty('dangerousFields')
  expect(result!).toHaveProperty('requiredFieldsMissing')
  return result!
}

const RICHTEXT_REQUIRED_SEED: Seed = {
  slug: 'pages',
  label: 'Page',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_body', alias: 'body', label: 'Body', type: 'richtext', requiredOnCreate: true },
  ],
}

const JSON_REQUIRED_SEED: Seed = {
  slug: 'configs',
  label: 'Config',
  displayNameAlias: 'name',
  branches: [
    { id: 'br_name', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true },
    { id: 'br_settings', alias: 'settings', label: 'Settings', type: 'json', requiredOnCreate: true },
  ],
}

const NUMBER_OPTS_SEED: Seed = {
  slug: 'inventory',
  label: 'Inventory',
  displayNameAlias: 'sku',
  branches: [
    { id: 'br_sku', alias: 'sku', label: 'SKU', type: 'text', requiredOnCreate: true },
    { id: 'br_rating', alias: 'rating', label: 'Rating', type: 'number', numberOptions: { min: 0, max: 5, step: 0.5 } },
  ],
}

const SCI_STEP_SEED: Seed = {
  slug: 'sci-step',
  label: 'Sci Step',
  displayNameAlias: 'sku',
  branches: [
    { id: 'br_sku', alias: 'sku', label: 'SKU', type: 'text', requiredOnCreate: true },
    { id: 'br_micro', alias: 'micro', label: 'Micro', type: 'number', numberOptions: { step: 1e-7 } },
  ],
}

const UUID_V4 = '550e8400-e29b-41d4-a716-446655440000'

const testIdGen = {
  uuid: () => UUID_V4,
  isValid: (v: unknown): v is string =>
    typeof v === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v),
}

const RELATION_SEED: Seed = {
  slug: 'articles',
  label: 'Article',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_author_id', alias: 'author_id', label: 'Author', type: 'relation', targetSeed: 'team' },
    { id: 'br_editor_id', alias: 'editor_id', label: 'Editor', type: 'relation', targetSeed: 'team', requiredOnCreate: true },
    { id: 'br_coauthor_ids', alias: 'coauthor_ids', label: 'Co-authors', type: 'relation', targetSeed: 'team', multiple: true },
  ],
}


const REPEATER_SEED: Seed = {
    slug: 'faq',
    label: 'FAQ',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
      {
        id: 'br_items', alias: 'items', label: 'Items', type: 'repeater',
        fields: [
          { id: 'br_question', alias: 'question', label: 'Question', type: 'text', requiredOnCreate: true },
          { id: 'br_answer', alias: 'answer', label: 'Answer', type: 'richtext' },
          { id: 'br_order', alias: 'order', label: 'Order', type: 'number' },
        ],
      },
    ],
  }

  function validateRepeater(
    payload: Record<string, unknown>,
    opts?: Parameters<typeof validateAndSanitizeSeedPayload>[2],
  ) {
    return validateAndSanitizeSeedPayload(REPEATER_SEED, payload, { operation: 'create', ...opts })
  }

  const richtextDoc = (text: string) => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  })

describe('relation field', () => {
  it('accepts a valid UUID v4', () => {
    const r = validateAndSanitizeSeedPayload(
      RELATION_SEED,
      { title: 'T', author_id: UUID_V4, editor_id: UUID_V4 },
      { operation: 'create', idGenerator: testIdGen, requireAtLeastOneValidField: true, enforceRequiredFields: true },
    )
    expect(r.data.author_id).toBe(UUID_V4)
    expect(r.details.some(d => d.field === 'author_id')).toBe(false)
  })

  it('rejects empty string for required relation', () => {
    const r = validateAndSanitizeSeedPayload(
      RELATION_SEED,
      { title: 'T', editor_id: '' },
      { operation: 'create', idGenerator: testIdGen, requireAtLeastOneValidField: true, enforceRequiredFields: true },
    )
    expect(r.details.some(d => d.field === 'editor_id')).toBe(true)
  })

  it('rejects a non-id-shaped string', () => {
    const r = validateAndSanitizeSeedPayload(
      RELATION_SEED,
      { title: 'T', author_id: 'hello', editor_id: UUID_V4 },
      { operation: 'create', idGenerator: testIdGen, requireAtLeastOneValidField: true, enforceRequiredFields: true },
    )
    expect(r.details.some(d => d.field === 'author_id')).toBe(true)
  })

  it('accepts null for optional relation when allowNull is true (update context)', () => {
    const r = validateAndSanitizeSeedPayload(
      RELATION_SEED,
      { title: 'T', author_id: null, editor_id: UUID_V4 },
      { operation: 'update', allowNull: true, idGenerator: testIdGen, requireAtLeastOneValidField: true, enforceRequiredFields: false },
    )
    expect(r.details.some(d => d.field === 'author_id')).toBe(false)
    expect(r.data.author_id).toBeNull()
  })

  it('rejects null for a required relation when allowNull is false', () => {
    const r = validateAndSanitizeSeedPayload(
      RELATION_SEED,
      { title: 'T', author_id: UUID_V4, editor_id: null },
      { operation: 'create', allowNull: false, idGenerator: testIdGen, requireAtLeastOneValidField: true, enforceRequiredFields: true },
    )
    expect(r.requiredFieldsMissing).toContain('editor_id')
  })

  it('throws when idGenerator is missing and seed has relation branches', () => {
    expect(() =>
      validateAndSanitizeSeedPayload(
        RELATION_SEED,
        { title: 'T', editor_id: UUID_V4 },
        { operation: 'create' },
      )
    ).toThrow('IIdGenerator must be provided')
  })

  it('accepts an array of valid UUIDs with no duplicates for a multi-relation field', () => {
    const r = validateAndSanitizeSeedPayload(
      RELATION_SEED,
      { title: 'T', editor_id: UUID_V4, coauthor_ids: [UUID_V4] },
      { operation: 'create', idGenerator: testIdGen, requireAtLeastOneValidField: true, enforceRequiredFields: true },
    )
    expect(r.data.coauthor_ids).toEqual([UUID_V4])
    expect(r.details.some(d => d.field === 'coauthor_ids')).toBe(false)
  })

  it('rejects duplicate ids in a multi-relation array', () => {
    const r = validateAndSanitizeSeedPayload(
      RELATION_SEED,
      { title: 'T', editor_id: UUID_V4, coauthor_ids: [UUID_V4, UUID_V4] },
      { operation: 'create', idGenerator: testIdGen, requireAtLeastOneValidField: true, enforceRequiredFields: true },
    )
    expect(r.details.some(d => d.field === 'coauthor_ids')).toBe(true)
  })

  it('accepts null for an optional multi-relation field when allowNull is true', () => {
    const r = validateAndSanitizeSeedPayload(
      RELATION_SEED,
      { title: 'T', editor_id: UUID_V4, coauthor_ids: null },
      { operation: 'update', allowNull: true, idGenerator: testIdGen, requireAtLeastOneValidField: true, enforceRequiredFields: false },
    )
    expect(r.data.coauthor_ids).toBeNull()
    expect(r.details.some(d => d.field === 'coauthor_ids')).toBe(false)
  })
})

describe('repeater field', () => {
  
  it('accepts a valid array of items', () => {
    const r = validateRepeater({
      title: 'My FAQ',
      items: [
        { question: 'Q1', answer: richtextDoc('A1'), order: 1 },
        { question: 'Q2', answer: richtextDoc('A2'), order: 2 },
      ],
    })
    expect(r.details).toEqual([])
    expect(r.data.items).toEqual([
      { question: 'Q1', answer: richtextDoc('A1'), order: 1 },
      { question: 'Q2', answer: richtextDoc('A2'), order: 2 },
    ])
  })

  it('accepts an empty array', () => {
    const r = validateRepeater({ title: 'My FAQ', items: [] })
    expect(r.details.some(d => d.field === 'items')).toBe(false)
    expect(r.data.items).toEqual([])
  })

  it('rejects a non-array value', () => {
    const r = validateRepeater({ title: 'My FAQ', items: { question: 'Q1' } })
    expect(r.details.some(d => d.field === 'items')).toBe(true)
    expect(r.data).not.toHaveProperty('items')
  })

  it('fails when a required sub-branch is missing in an item', () => {
    const r = validateRepeater({
      title: 'My FAQ',
      items: [{ answer: 'A1' }],
    })
    expect(r.details.some(d => d.field === 'items[0].question')).toBe(true)
    expect(r.data).not.toHaveProperty('items')
  })

  it('labels a nested repeater sub-field error with its full path, not the top-level container (issue #153)', () => {
    const r = validateRepeater({
      title: 'My FAQ',
      items: [{ question: 123, answer: richtextDoc('A1'), order: 1 }],
    })
    const detail = r.details.find(d => d.field === 'items[0].question')
    expect(detail).toBeDefined()
    expect(detail?.received).toBe('number')
    expect(r.details.some(d => d.field === 'items')).toBe(false)
  })

  it('strips unknown keys from each item', () => {
    const r = validateRepeater({
      title: 'My FAQ',
      items: [{ question: 'Q1', answer: richtextDoc('A1'), order: 1, legacyAlias: 'old-data' }],
    })
    expect(r.details).toEqual([])
    expect(r.data.items).toEqual([{ question: 'Q1', answer: richtextDoc('A1'), order: 1 }])
    expect(r.data.items as unknown[]).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ legacyAlias: expect.anything() })]),
    )
  })

  it('rejects disallowed sub-types (relation/nested repeater) by ignoring them', () => {
    const seedWithDisallowed: Seed = {
      ...REPEATER_SEED,
      branches: [
        REPEATER_SEED.branches[0],
        {
          id: 'br_items', alias: 'items', label: 'Items', type: 'repeater',
          fields: [
            { id: 'br_question', alias: 'question', label: 'Question', type: 'text', requiredOnCreate: true },
            { id: 'br_rel', alias: 'rel', label: 'Rel', type: 'relation', targetSeed: 'tags' },
            { id: 'br_nested', alias: 'nested', label: 'Nested', type: 'repeater', fields: [] },
          ],
        },
      ],
    }
    const r = validateAndSanitizeSeedPayload(seedWithDisallowed, {
      title: 'My FAQ',
      items: [{ question: 'Q1', rel: 'should-be-stripped', nested: [] }],
    }, { operation: 'create' })
    expect(r.details).toEqual([])
    expect(r.data.items).toEqual([{ question: 'Q1' }])
  })

  const SEED_WITH_FILE_SUBFIELD: Seed = {
    ...REPEATER_SEED,
    branches: [
      REPEATER_SEED.branches[0],
      {
        id: 'br_items', alias: 'items', label: 'Items', type: 'repeater',
        fields: [{ id: 'br_image', alias: 'image', label: 'Image', type: 'file', fileOptions: { accept: 'image' } }],
      },
    ],
  }

  it('validates a file sub-field with the same rules as a top-level file and returns its URL', () => {
    const result = validateAndSanitizeSeedPayload(SEED_WITH_FILE_SUBFIELD, {
      title: 'My FAQ',
      items: [{ image: { url: 'https://a.com/a.png', size: 10 } }],
    }, { operation: 'create' })

    expect(result.details).toEqual([])
    expect(result.data.items).toEqual([{ image: 'https://a.com/a.png' }])
  })

  it('rejects a file sub-field whose extension is outside accept', () => {
    const result = validateAndSanitizeSeedPayload(SEED_WITH_FILE_SUBFIELD, {
      title: 'My FAQ',
      items: [{ image: 'https://a.com/a.pdf' }],
    }, { operation: 'create' })

    expect(result.details.some(d => d.field === 'items[0].image')).toBe(true)
  })
})

describe('group field', () => {
  const GROUP_SEED: Seed = {
    slug: 'pages',
    label: 'Page',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
      {
        id: 'br_cover', alias: 'cover', label: 'Cover', type: 'group',
        fields: [
          { id: 'br_image', alias: 'image', label: 'Image', type: 'file', fileOptions: { accept: 'image', maxSize: 1024 }, requiredOnCreate: true, requiredOnUpdate: true },
          { id: 'br_alt', alias: 'alt', label: 'Alt', type: 'text', requiredOnCreate: true, requiredOnUpdate: true },
          { id: 'br_caption', alias: 'caption', label: 'Caption', type: 'text' },
          { id: 'br_wide', alias: 'wide', label: 'Wide', type: 'boolean' },
        ],
      },
    ],
  }

  const REQUIRED_GROUP_SEED: Seed = {
    ...GROUP_SEED,
    branches: [
      GROUP_SEED.branches[0],
      { ...GROUP_SEED.branches[1], requiredOnCreate: true, requiredOnUpdate: true },
    ],
  }

  const IMAGE = 'https://a.com/api/media/cover.png'

  function validateGroup(
    payload: Record<string, unknown>,
    opts?: Parameters<typeof validateAndSanitizeSeedPayload>[2],
    seed: Seed = GROUP_SEED,
  ) {
    return validateAndSanitizeSeedPayload(seed, payload, { operation: 'create', ...opts })
  }

  it('returns a valid group as an object holding only the declared keys', () => {
    const result = validateGroup({ title: 'T', cover: { image: IMAGE, alt: 'A', legacy: 'old' } })

    expect(result.details).toEqual([])
    expect(result.data.cover).toEqual({ image: IMAGE, alt: 'A' })
  })

  it('rejects a group sent as an array with a detail on the group field', () => {
    const result = validateGroup({ title: 'T', cover: [{ image: IMAGE, alt: 'A' }] })

    expect(result.details.some(d => d.field === 'cover')).toBe(true)
    expect(result.data).not.toHaveProperty('cover')
  })

  it('reports a missing required sub-field on the sub-field path when the group is present', () => {
    const result = validateGroup({ title: 'T', cover: { image: IMAGE } })

    expect(result.details.some(d => d.field === 'cover.alt')).toBe(true)
    expect(result.details.some(d => d.field === 'cover')).toBe(false)
    expect(result.data).not.toHaveProperty('cover')
  })

  it('accepts an optional group whose sub-fields are all empty and does not store it', () => {
    const result = validateGroup({ title: 'T', cover: { image: '', alt: '  ', caption: null, wide: false } })

    expect(result.details).toEqual([])
    expect(result.data).not.toHaveProperty('cover')
  })

  it('rejects a required group whose sub-fields are all empty as a missing required field', () => {
    const result = validateGroup({ title: 'T', cover: { image: '', alt: '' } }, undefined, REQUIRED_GROUP_SEED)

    expect(result.requiredFieldsMissing).toContain('cover')
    expect(result.data).not.toHaveProperty('cover')
  })

  it('treats null on create (allowNull false) as an absent group, not a type error', () => {
    const result = validateGroup({ title: 'T', cover: null }, { allowNull: false })

    expect(result.details).toEqual([])
    expect(result.data).not.toHaveProperty('cover')
  })

  it('keeps null on update (allowNull true) so the stored group is cleared', () => {
    const result = validateGroup({ cover: null }, { operation: 'update', allowNull: true })

    expect(result.details).toEqual([])
    expect(result.data.cover).toBeNull()
  })

  it('applies requiredOnUpdate of a sub-field on update when the group is sent', () => {
    const result = validateGroup({ cover: { image: IMAGE } }, { operation: 'update' })

    expect(result.details.some(d => d.field === 'cover.alt')).toBe(true)
  })

  it('rejects a file sub-field whose extension is outside accept on the sub-field path', () => {
    const result = validateGroup({ title: 'T', cover: { image: 'https://a.com/api/media/cover.pdf', alt: 'A' } })

    expect(result.details.some(d => d.field === 'cover.image')).toBe(true)
  })

  it('rejects a file sub-field whose declared size exceeds maxSize', () => {
    const result = validateGroup({ title: 'T', cover: { image: { url: IMAGE, size: 2048 }, alt: 'A' } })

    expect(result.details.some(d => d.field === 'cover.image' && d.expected.includes('maxSize'))).toBe(true)
  })

  it('skips required sub-fields when enforceRequiredFields is false', () => {
    const result = validateGroup({ title: 'T', cover: { caption: 'only a caption' } }, { enforceRequiredFields: false })

    expect(result.details).toEqual([])
    expect(result.data.cover).toEqual({ caption: 'only a caption' })
  })
})

describe('repeater cardinality bounds', () => {
  function seedWithBounds(bounds: { minItems?: number; maxItems?: number }): Seed {
    return {
      slug: 'faq',
      label: 'FAQ',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
        {
          id: 'br_items', alias: 'items', label: 'Items', type: 'repeater',
          ...bounds,
          fields: [
            { id: 'br_question', alias: 'question', label: 'Question', type: 'text', requiredOnCreate: true },
          ],
        },
      ],
    }
  }

  function validate(seed: Seed, payload: Record<string, unknown>) {
    return validateAndSanitizeSeedPayload(seed, payload, { operation: 'create' })
  }

  it('maxItems: a 3-item array fails, a 2-item array passes', () => {
    const seed = seedWithBounds({ maxItems: 2 })
    const tooMany = validate(seed, {
      title: 'My FAQ',
      items: [{ question: 'Q1' }, { question: 'Q2' }, { question: 'Q3' }],
    })
    expect(tooMany.details.some(d => d.field === 'items')).toBe(true)

    const ok = validate(seed, {
      title: 'My FAQ',
      items: [{ question: 'Q1' }, { question: 'Q2' }],
    })
    expect(ok.details).toEqual([])
    expect(ok.data.items).toHaveLength(2)
  })

  it('minItems: an explicit empty array fails, a 1-item array passes', () => {
    const seed = seedWithBounds({ minItems: 1 })
    const empty = validate(seed, { title: 'My FAQ', items: [] })
    expect(empty.details.some(d => d.field === 'items')).toBe(true)

    const ok = validate(seed, { title: 'My FAQ', items: [{ question: 'Q1' }] })
    expect(ok.details).toEqual([])
    expect(ok.data.items).toHaveLength(1)
  })

  it('minItems: an absent/null value still passes (bounds gate length, not presence)', () => {
    const seed = seedWithBounds({ minItems: 1 })
    const absent = validate(seed, { title: 'My FAQ' })
    expect(absent.details.some(d => d.field === 'items')).toBe(false)

    const nullValue = validateAndSanitizeSeedPayload(seed, { title: 'My FAQ', items: null }, { operation: 'create', allowNull: true })
    expect(nullValue.details.some(d => d.field === 'items')).toBe(false)
  })

  it('minItems with requiredOnCreate: an absent value fails', () => {
    const seed = seedWithBounds({ minItems: 1 })
    seed.branches[1].requiredOnCreate = true
    const r = validate(seed, { title: 'My FAQ' })
    expect(r.details.some(d => d.field === 'items')).toBe(true)
  })

  it('minItems: 1, maxItems: 1 round-trips exactly one item; rejects 0 and 2 when provided', () => {
    const seed = seedWithBounds({ minItems: 1, maxItems: 1 })

    const one = validate(seed, { title: 'My FAQ', items: [{ question: 'Q1' }] })
    expect(one.details).toEqual([])
    expect(one.data.items).toEqual([{ question: 'Q1' }])

    const zero = validate(seed, { title: 'My FAQ', items: [] })
    expect(zero.details.some(d => d.field === 'items')).toBe(true)

    const two = validate(seed, {
      title: 'My FAQ',
      items: [{ question: 'Q1' }, { question: 'Q2' }],
    })
    expect(two.details.some(d => d.field === 'items')).toBe(true)
  })

  it('bounds on a non-repeater branch do not affect that branch validation', () => {
    const seed: Seed = {
      slug: 'faq',
      label: 'FAQ',
      displayNameAlias: 'title',
      branches: [
        {
          id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true,
          minItems: 1, maxItems: 1,
        } as Seed['branches'][number],
      ],
    }
    const r = validateAndSanitizeSeedPayload(seed, { title: 'Hello' }, { operation: 'create' })
    expect(r.details).toEqual([])
    expect(r.data.title).toBe('Hello')
  })

  it('two seeds identical except for maxItems compile to different schemas (no cache collision)', () => {
    const seedNoBound = seedWithBounds({})
    const seedMax1 = seedWithBounds({ maxItems: 1 })

    const payload = {
      title: 'My FAQ',
      items: [{ question: 'Q1' }, { question: 'Q2' }],
    }

    const noBoundResult = validate(seedNoBound, payload)
    expect(noBoundResult.details).toEqual([])
    expect(noBoundResult.data.items).toHaveLength(2)

    const max1Result = validate(seedMax1, payload)
    expect(max1Result.details.some(d => d.field === 'items')).toBe(true)
  })

  it('two seeds identical except for sub-branch numberOptions compile to different schemas (no cache collision)', () => {
    const seedWithSubBounds = (numberOptions: { min?: number; max?: number; step?: number }): Seed => ({
      slug: 'faq',
      label: 'FAQ',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
        {
          id: 'br_items', alias: 'items', label: 'Items', type: 'repeater',
          fields: [
            { id: 'br_question', alias: 'question', label: 'Question', type: 'text', requiredOnCreate: true },
            { id: 'br_rating', alias: 'rating', label: 'Rating', type: 'number', numberOptions },
          ],
        },
      ],
    })

    const seedA = seedWithSubBounds({ min: 1, max: 10, step: 1 })
    const seedB = seedWithSubBounds({ min: 5, max: 20, step: 2 })

    const payload = {
      title: 'My FAQ',
      items: [{ question: 'Q1', rating: 15 }],
    }

    const resultA = validateAndSanitizeSeedPayload(seedA, payload, { operation: 'create' })
    expect(resultA.details.some(d => d.field === 'items[0].rating')).toBe(true)

    const resultB = validateAndSanitizeSeedPayload(seedB, payload, { operation: 'create' })
    expect(resultB.details).toEqual([])
    expect(resultB.data.items).toEqual([{ question: 'Q1', rating: 15 }])
  })

  it('does not cache-collide when enforceRequiredFields option differs', () => {
    const seed: Seed = {
      slug: 'cache-test-required-fields',
      label: 'Cache Test Required Fields',
      displayNameAlias: 'title',
      branches: [
        { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
      ],
    }

    // Call A: enforceRequiredFields = true (default) -> field is required.
    // If it's missing, it fails because it's required.
    const rA = validateAndSanitizeSeedPayload(seed, {}, { operation: 'create', enforceRequiredFields: true, requireAtLeastOneValidField: false })
    expect(rA.details.some(d => d.field === 'title')).toBe(true)

    // Call B: enforceRequiredFields = false -> field is optional, should pass without issues.
    const rB = validateAndSanitizeSeedPayload(seed, {}, { operation: 'create', enforceRequiredFields: false, requireAtLeastOneValidField: false })
    expect(rB.details).toEqual([])
  })
})

describe('#184 — repeater sub-fields respect enforceRequiredFields (#5)', () => {
  const REPEATER_REQUIRED_SEED: Seed = {
    slug: 'slides',
    label: 'Slides',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
      {
        id: 'br_slides', alias: 'slides', label: 'Slides', type: 'repeater',
        fields: [
          { id: 'br_heading', alias: 'heading', label: 'Heading', type: 'text', requiredOnCreate: true },
          { id: 'br_caption', alias: 'caption', label: 'Caption', type: 'text' },
        ],
      },
    ],
  }

  it('enforces required sub-field when enforceRequiredFields=true', () => {
    const r = validateAndSanitizeSeedPayload(
      REPEATER_REQUIRED_SEED,
      { title: 'T', slides: [{ caption: 'no heading here' }] },
      { operation: 'create', enforceRequiredFields: true },
    )
    expect(r.data).not.toHaveProperty('slides')
  })

  it('treats required sub-field as optional when enforceRequiredFields=false', () => {
    const r = validateAndSanitizeSeedPayload(
      REPEATER_REQUIRED_SEED,
      { title: 'T', slides: [{ caption: 'no heading here' }] },
      { operation: 'create', enforceRequiredFields: false },
    )
    expect(r.details.some(d => d.field.startsWith('slides'))).toBe(false)
    expect(r.data.slides).toEqual([{ caption: 'no heading here' }])
  })
})

describe('#444 — repeater required sub-fields reject value-level emptiness', () => {
  const REPEATER_VALUE_EMPTINESS_SEED: Seed = {
    slug: 'rep',
    label: 'Rep',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
      {
        id: 'br_items', alias: 'items', label: 'Items', type: 'repeater',
        fields: [
          { id: 'br_item_title', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
          { id: 'br_price', alias: 'price', label: 'Price', type: 'number', requiredOnCreate: true },
        ],
      },
    ],
  }

  function validate(items: unknown) {
    return validateAndSanitizeSeedPayload(
      REPEATER_VALUE_EMPTINESS_SEED,
      { title: 'T', items },
      { operation: 'create' },
    )
  }

  it('rejects a whitespace-only value for a required text sub-field', () => {
    const r = validate([{ title: '   ', price: 1 }])

    expect(r.details.some(d => d.field === 'items[0].title')).toBe(true)
    expect(r.data).not.toHaveProperty('items')
  })

  it('rejects an empty string for a required number sub-field instead of silently dropping the key', () => {
    const r = validate([{ title: 'Widget', price: '' }])

    expect(r.details.some(d => d.field === 'items[0].price')).toBe(true)
    expect(r.data).not.toHaveProperty('items')
  })

  it('accepts a fully populated item unaffected by the emptiness check', () => {
    const r = validate([{ title: 'Widget', price: 9.99 }])

    expect(r.details).toEqual([])
    expect(r.data.items).toEqual([{ title: 'Widget', price: 9.99 }])
  })
})

// Regression: https://github.com/ (issue #152) — empty string on a nullable field
// must resolve to `null`, not be rejected by the `withNullable` union.
describe('empty string on nullable fields (issue #152)', () => {
  function validate(payload: Record<string, unknown>) {
    return validateAndSanitizeSeedPayload(
      CHAOS_SEED,
      { title: 'Valid Title', qty: 1, ...payload },
      { operation: 'update', allowNull: true, requireAtLeastOneValidField: false },
    )
  }

  it('number: "" resolves to null', () => {
    const r = validate({ price: '' })
    expect(r.details.some(d => d.field === 'price')).toBe(false)
    expect(r.data.price).toBeNull()
  })

  it('boolean: "" resolves to null', () => {
    const r = validate({ active: '' })
    expect(r.details.some(d => d.field === 'active')).toBe(false)
    expect(r.data.active).toBeNull()
  })

  it('date: "" resolves to null', () => {
    const r = validate({ publishedAt: '' })
    expect(r.details.some(d => d.field === 'publishedAt')).toBe(false)
    expect(r.data.publishedAt).toBeNull()
  })

  it('json: "" resolves to null', () => {
    const r = validate({ meta: '' })
    expect(r.details.some(d => d.field === 'meta')).toBe(false)
    expect(r.data.meta).toBeNull()
  })

  it('file: "" resolves to null', () => {
    const r = validate({ cover: '' })
    expect(r.details.some(d => d.field === 'cover')).toBe(false)
    expect(r.data.cover).toBeNull()
  })

  it('file (asset-list): "" resolves to null', () => {
    const r = validate({ gallery: '' })
    expect(r.details.some(d => d.field === 'gallery')).toBe(false)
    expect(r.data.gallery).toBeNull()
  })

  it('repeater: "" resolves to null', () => {
    const r = validateAndSanitizeSeedPayload(
      REPEATER_SEED,
      { title: 'My FAQ', items: '' },
      { operation: 'update', allowNull: true, requireAtLeastOneValidField: false },
    )
    expect(r.details.some(d => d.field === 'items')).toBe(false)
    expect(r.data.items).toBeNull()
  })

  it('number: null still resolves to null (no regression)', () => {
    const r = validate({ price: null })
    expect(r.details.some(d => d.field === 'price')).toBe(false)
    expect(r.data.price).toBeNull()
  })

  it('number: "" is rejected when allowNull is false', () => {
    const r = validateAndSanitizeSeedPayload(
      CHAOS_SEED,
      { title: 'Valid Title', qty: 1, price: '' },
      { operation: 'update', allowNull: false, requireAtLeastOneValidField: false },
    )
    expect(r.data.price).toBeUndefined()
  })
})

// Regression: issue #443 — JSON.stringify (recursive) ran BEFORE the depth guard as a
// fail-fast size pre-check, so a `json` branch payload nested past a few thousand
// levels threw an uncaught RangeError from inside the Zod transform instead of
// failing validation with a normal issue.
describe('json branch: deep nesting past JSON_MAX_DEPTH (issue #443)', () => {
  it('rejects a json payload nested by orders of magnitude past the depth cap without a RangeError', () => {
    let deep: Record<string, unknown> = { leaf: true }
    for (let i = 0; i < 5000; i++) {
      deep = { child: deep }
    }

    expect(() => validateAndSanitizeSeedPayload(
      CHAOS_SEED,
      { title: 'Valid Title', qty: 1, meta: deep },
      { operation: 'update', requireAtLeastOneValidField: false },
    )).not.toThrow()

    const r = validateAndSanitizeSeedPayload(
      CHAOS_SEED,
      { title: 'Valid Title', qty: 1, meta: deep },
      { operation: 'update', requireAtLeastOneValidField: false },
    )
    expect(r.details.some(d => d.field === 'meta' && d.expected.includes('maxDepth'))).toBe(true)
  })
})

// Regression: issue #182 — explicit null when allowNull is false
// must produce a ValidationDetail and NOT be coerced to undefined.
describe('explicit null when allowNull is false (issue #182)', () => {
  function validateWithAllowNullFalse(payload: Record<string, unknown>) {
    return validateAndSanitizeSeedPayload(
      CHAOS_SEED,
      { title: 'Valid Title', qty: 1, ...payload },
      { operation: 'update', allowNull: false, requireAtLeastOneValidField: false },
    )
  }

  it('number: null is rejected when allowNull is false', () => {
    const r = validateWithAllowNullFalse({ price: null })
    expect(r.details.some(d => d.field === 'price')).toBe(true)
    expect(r.data.price).toBeUndefined()
  })

  it('boolean: null is rejected when allowNull is false', () => {
    const r = validateWithAllowNullFalse({ active: null })
    expect(r.details.some(d => d.field === 'active')).toBe(true)
    expect(r.data.active).toBeUndefined()
  })

  it('date: null is rejected when allowNull is false', () => {
    const r = validateWithAllowNullFalse({ publishedAt: null })
    expect(r.details.some(d => d.field === 'publishedAt')).toBe(true)
    expect(r.data.publishedAt).toBeUndefined()
  })

  it('json: null is rejected when allowNull is false', () => {
    const r = validateWithAllowNullFalse({ meta: null })
    expect(r.details.some(d => d.field === 'meta')).toBe(true)
    expect(r.data.meta).toBeUndefined()
  })

  it('file: null is rejected when allowNull is false', () => {
    const r = validateWithAllowNullFalse({ cover: null })
    expect(r.details.some(d => d.field === 'cover')).toBe(true)
    expect(r.data.cover).toBeUndefined()
  })

  it('file (asset-list): null is rejected when allowNull is false', () => {
    const r = validateWithAllowNullFalse({ gallery: null })
    expect(r.details.some(d => d.field === 'gallery')).toBe(true)
    expect(r.data.gallery).toBeUndefined()
  })

  it('repeater: null is rejected when allowNull is false', () => {
    const r = validateAndSanitizeSeedPayload(
      REPEATER_SEED,
      { title: 'My FAQ', items: null },
      { operation: 'update', allowNull: false, requireAtLeastOneValidField: false },
    )
    expect(r.details.some(d => d.field === 'items')).toBe(true)
    expect(r.data.items).toBeUndefined()
  })
})
describe('repeater row identity', () => {
  const SEED: Seed = {
    slug: 'team',
    label: 'Team',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_title', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_items', alias: 'items', label: 'Items', type: 'repeater', fields: [{ id: 'br_n', alias: 'name', label: 'Name', type: 'text' }] },
      { id: 'br_cover', alias: 'cover', label: 'Cover', type: 'group', fields: [{ id: 'br_alt', alias: 'alt', label: 'Alt', type: 'text' }] },
    ],
  }

  it('keeps the _id sent with a row', () => {
    const result = validateAndSanitizeSeedPayload(SEED, { items: [{ _id: 'anna', name: 'Anna' }] })

    expect(result.details).toEqual([])
    expect(result.data.items).toEqual([{ _id: 'anna', name: 'Anna' }])
  })

  it.each([null, ''])('treats an _id of %j as absent', (_id) => {
    const result = validateAndSanitizeSeedPayload(SEED, { items: [{ _id, name: 'Anna' }] })

    expect(result.details).toEqual([])
    expect(result.data.items).toStrictEqual([{ _id: undefined, name: 'Anna' }])
  })

  it('reports a malformed _id at items[0]._id', () => {
    const result = validateAndSanitizeSeedPayload(SEED, { items: [{ _id: 'not valid', name: 'Anna' }] }, { requireAtLeastOneValidField: false })

    expect(result.details).toEqual([expect.objectContaining({ field: 'items[0]._id', expected: 'valid-row-id' })])
  })

  it('reports a repeated _id on the second row', () => {
    const result = validateAndSanitizeSeedPayload(SEED, { items: [{ _id: 'anna' }, { _id: 'anna' }] }, { requireAtLeastOneValidField: false })

    expect(result.details).toEqual([expect.objectContaining({ field: 'items[1]._id', expected: 'unique-row-id' })])
  })

  it('strips _id inside a group', () => {
    const result = validateAndSanitizeSeedPayload(SEED, { cover: { _id: 'x', alt: 'A' } })

    expect(result.data.cover).toStrictEqual({ alt: 'A' })
  })
})

describe('validateAndSanitizeSeedPayload — input edges', () => {
  const EDGES: Seed = {
    slug: 'edges',
    label: 'Edge',
    displayNameAlias: 'code',    branches: [
      { id: 'br_1', alias: 'code', label: 'Code', type: 'text', textOptions: { minLength: 2, maxLength: 3 } },
      { id: 'br_2', alias: 'notes', label: 'Notes', type: 'text', format: 'markdown' },
      { id: 'br_3', alias: 'amount', label: 'Amount', type: 'number', numberOptions: { step: 0.1 } },
      { id: 'br_4', alias: 'when', label: 'When', type: 'date' },
      { id: 'br_5', alias: 'blob', label: 'Blob', type: 'json' },
      { id: 'br_6', alias: 'cover', label: 'Cover', type: 'file' },
      { id: 'br_7', alias: 'body', label: 'Body', type: 'richtext' },
      { id: 'br_8', alias: 'meta', label: 'Meta', type: 'group', fields: [
        { id: 'br_8a', alias: 'constructor', label: 'Constructor', type: 'text', requiredOnCreate: true },
        { id: 'br_8b', alias: 'note', label: 'Note', type: 'text' },
      ] },
    ],
  }
  // A failed parse keeps no data, so the payload-level `data` issue follows every field error.
  const run = (payload: Record<string, unknown>, maxTextLength?: number) => {
    const result = validateAndSanitizeSeedPayload(EDGES, payload, { maxTextLength })
    return { ...result, details: result.details.filter((detail) => detail.field !== 'data') }
  }

  it('counts minLength and maxLength in characters, not in UTF-16 units', () => {
    const accepted = run({ code: '👍👍👍' })
    const rejected = run({ code: '👍' })

    expect(accepted.details).toEqual([])
    expect(rejected.details).toMatchObject([{ field: 'code', expected: 'string(min:2)' }])
  })

  it('keeps the leading indentation of a markdown value', () => {
    const result = run({ notes: '\n    const a = 1\n\n' })

    expect(result.data.notes).toBe('    const a = 1')
  })

  it.each([[0.1 + 0.2, true], [0.3, true], [1234567.8, true], [0.35, false], [0.3000001, false]])(
    'checks %f against step 0.1 within floating point error: accepted %s',
    (amount, accepted) => {
      const result = run({ amount })

      expect(result.details.length === 0).toBe(accepted)
    },
  )

  it.each([
    ['2024-03-10T23:59:59+14:00', true], ['0050-03-10', true], ['2024-03-10T24:00', false],
    ['2024-03-10T10:60', false], ['2024-03-10T10:00+23:00', false], ['2024-03-10T10:00+01:75', false],
    ['0050-02-30', false],
  ])('accepts the date %s: %s', (when, accepted) => {
    const result = run({ when })

    expect(result.details.length === 0).toBe(accepted)
  })

  it('refuses a __proto__ key in a json value instead of dropping it', () => {
    const result = run({ blob: JSON.parse('{"a":{"__proto__":1}}') as unknown })

    expect(result.details).toMatchObject([{ field: 'blob', expected: 'json(no __proto__ key)' }])
  })

  it('reports one error for a json value of the wrong type', () => {
    const result = run({ blob: 12 })

    expect(result.details).toMatchObject([{ field: 'blob', expected: 'json(object|array)' }])
    expect(result.details).toHaveLength(1)
  })

  it('refuses a file URL longer than 8192 characters', () => {
    const result = run({ cover: `https://example.com/${'a'.repeat(8192)}.png` })

    expect(result.details).toMatchObject([{ field: 'cover' }])
  })

  it('applies the richtext size limit to the content sent, not to the generated document', () => {
    const result = run({ body: 'a'.repeat(100) }, 100)

    expect(result.details).toEqual([])
  })

  it('reports one error for an oversize richtext document', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(200) }] }] }

    const result = run({ body: doc }, 100)

    expect(result.details).toMatchObject([{ field: 'body', expected: 'richtext(max:100)' }])
    expect(result.details).toHaveLength(1)
  })

  it('reports one error for a richtext document nested too deep', () => {
    let node: Record<string, unknown> = { type: 'paragraph' }
    for (let i = 0; i < 60; i++) node = { type: 'blockquote', content: [node] }

    const result = run({ body: { type: 'doc', content: [node] } })

    expect(result.details).toMatchObject([{ field: 'body', expected: 'richtext(maxDepth:50)' }])
    expect(result.details).toHaveLength(1)
  })

  it.each(['Learn javascript: the good parts', 'javascript:alert(1)'])('stores the plain text %s as text', (body) => {
    const result = run({ body })

    expect(result.dangerousFields).toEqual([])
    expect(JSON.stringify(result.data.body)).toContain(body)
    expect(JSON.stringify(result.data.body)).not.toContain('marks')
  })

  it('still refuses javascript: as the destination of a link', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
    ] }] }

    const result = run({ body: doc })

    expect(result.dangerousFields).toEqual(['body'])
  })

  it('treats an absent sub-field aliased constructor as absent', () => {
    const result = run({ meta: { note: 'n' } })

    expect(result.details).toMatchObject([{ field: 'meta.constructor', expected: 'string', received: 'undefined' }])
    expect(result.details).toHaveLength(1)
  })
})
