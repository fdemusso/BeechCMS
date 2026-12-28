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


describe('unhandled branch type', () => {
  it('throws a descriptive error for an unrecognized branch type', () => {
    const badSeed: Seed = {
      slug: 'broken',
      label: 'Broken',
      displayNameAlias: 'x',
      branches: [
        { id: 'br_x', alias: 'x', label: 'X', type: 'mystery' } as unknown as Branch,
      ],
    }
    expect(() => validateAndSanitizeSeedPayload(badSeed, { x: 'value' })).toThrow('Unhandled branch type')
  })
})

describe('isValidContentStatus', () => {
  it('returns true for each valid status value', () => {
    expect(isValidContentStatus('draft')).toBe(true)
    expect(isValidContentStatus('review')).toBe(true)
    expect(isValidContentStatus('published')).toBe(true)
  })

  it('returns false for invalid or non-string values', () => {
    expect(isValidContentStatus('archived')).toBe(false)
    expect(isValidContentStatus(123)).toBe(false)
    expect(isValidContentStatus(null)).toBe(false)
  })
})

describe('garbage keys and overall resilience (§10)', () => {
  it('isolates unknown properties into unknownAliases without failing valid keys', () => {
    const r = safeValidate({
      ...validBase(),
      junkKey: 'immondizia',
      systemId: 12345,
      __proto__: { injected: true },
    })
    expect(r.unknownAliases).toContain('junkKey')
    expect(r.unknownAliases).toContain('systemId')
    // strict object parsing drops unrecognized properties from output data
    expect(r.data).not.toHaveProperty('junkKey')
    expect(r.data).not.toHaveProperty('systemId')
  })

  it('handles a completely empty payload gracefully', () => {
    const r = safeValidate({})
    expect(r.requiredFieldsMissing).toContain('title')
    expect(r.requiredFieldsMissing).toContain('qty')
    expect(r.hasAnyValidField).toBe(false)
  })

  it('keeps data empty when validation fails overall to ensure atomic writes', () => {
    // cover fails as it expects url string, causing overall validation failure
    const r = safeValidate({ ...validBase(), cover: 'garbage-non-url' })
    expect(r.details.some(d => d.field === 'cover')).toBe(true)
    expect(r.data).toEqual({})
    expect(r.hasAnyValidField).toBe(false)
  })
})

describe('missing required field dedup with Zod v4 (#175)', () => {
  it('reports exactly one detail for a missing required field, not a duplicate generic one', () => {
    const r = safeValidate({})
    const titleDetails = r.details.filter(d => d.field === 'title')
    expect(titleDetails).toHaveLength(1)
    expect(titleDetails[0]).toMatchObject({ expected: 'required-field', received: 'missing' })
  })

  it('reports exactly one detail for a missing required richtext field (#445)', () => {
    const r = validateAndSanitizeSeedPayload(RICHTEXT_REQUIRED_SEED, { title: 'T' }, { operation: 'create' })

    const bodyDetails = r.details.filter(d => d.field === 'body')
    expect(bodyDetails).toHaveLength(1)
    expect(bodyDetails[0]).toMatchObject({ expected: 'required-field', received: 'missing' })
  })

  it('still reports a real type-mismatch detail for a present-but-wrong-typed field', () => {
    const r = safeValidate({ ...validBase(), qty: 'not-a-number' })
    const qtyDetails = r.details.filter(d => d.field === 'qty')
    expect(qtyDetails.length).toBeGreaterThan(0)
    expect(qtyDetails.some(d => d.expected === 'number')).toBe(true)
  })
})

describe('requireAtLeastOneValidField and undefined key stripping (#445)', () => {
  it('does not treat empty-string-to-undefined keys as valid fields when requireAtLeastOneValidField is enabled', () => {
    const r = validateAndSanitizeSeedPayload(
      CHAOS_SEED,
      { price: '' },
      { enforceRequiredFields: false, requireAtLeastOneValidField: true },
    )

    expect(r.hasAnyValidField).toBe(false)
    expect(r.details).toContainEqual(
      expect.objectContaining({
        field: 'data',
        expected: 'at-least-one-valid-field',
        received: 'empty',
      }),
    )
    expect(r.data).not.toHaveProperty('price')
  })

  it('strips keys whose value resolved to undefined from validated data', () => {
    const r = validateAndSanitizeSeedPayload(
      CHAOS_SEED,
      { title: 'Valid Title', qty: 1, price: '' },
      { operation: 'create' },
    )

    expect(r.data.title).toBe('Valid Title')
    expect(r.data.qty).toBe(1)
    expect(r.data).not.toHaveProperty('price')
  })
})

describe('required json field emptiness detection', () => {
  it('treats an empty object as empty for a required json field', () => {
    const r = validateAndSanitizeSeedPayload(JSON_REQUIRED_SEED, { name: 'X', settings: {} }, { operation: 'create' })
    expect(r.requiredFieldsMissing).toContain('settings')
  })

  it('treats a non-empty object as present for a required json field', () => {
    const r = validateAndSanitizeSeedPayload(JSON_REQUIRED_SEED, { name: 'X', settings: { a: 1 } }, { operation: 'create' })
    expect(r.requiredFieldsMissing).not.toContain('settings')
  })
})

describe('tags branch value validation', () => {
  const PRIORITY_OPTIONS = [
    { value: 'low', color: '#64748b' },
    { value: 'high', color: '#ef4444' },
  ]
  const TAGS_SEED: Seed = {
    slug: 'posts',
    label: 'Post',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_07', alias: 'tags', label: 'Tags', type: 'tags' },
      { id: 'br_11', alias: 'priority', label: 'Priority', type: 'tags', multiple: false, options: PRIORITY_OPTIONS },
      {
        id: 'br_12', alias: 'labels', label: 'Labels', type: 'tags',
        options: [...PRIORITY_OPTIONS, { value: 'mid', color: '#f59e0b' }],
      },
    ],
  }
  const REQUIRED_SINGLE_SEED: Seed = {
    ...TAGS_SEED,
    branches: [{ ...TAGS_SEED.branches[2], requiredOnCreate: true }],
  }

  it('a value outside the options is rejected with tags(one-of) and yields no data', () => {
    const result = validateAndSanitizeSeedPayload(TAGS_SEED, { priority: ['urgent'] })

    expect(result.details[0]).toMatchObject({ field: 'priority', expected: 'tags(one-of:low|high)' })
    expect(result.data).not.toHaveProperty('priority')
  })

  it('case and whitespace variants of an option are rejected with tags(one-of)', () => {
    const variants = [['High'], [' high']]

    const results = variants.map(priority => validateAndSanitizeSeedPayload(TAGS_SEED, { priority }))

    expect(results.map(result => result.details[0]?.expected)).toEqual(['tags(one-of:low|high)', 'tags(one-of:low|high)'])
  })

  it('duplicate option values are rejected with tags(unique) instead of merged', () => {
    const result = validateAndSanitizeSeedPayload(TAGS_SEED, { labels: ['low', 'low'] })

    expect(result.details[0]).toMatchObject({ field: 'labels', expected: 'tags(unique)' })
  })

  it('duplicate free tags are rejected with tags(unique)', () => {
    const result = validateAndSanitizeSeedPayload(TAGS_SEED, { tags: ['a', 'a'] })

    expect(result.details[0]).toMatchObject({ field: 'tags', expected: 'tags(unique)' })
  })

  it('a single-choice tags branch rejects two distinct values with tags(max:1)', () => {
    const result = validateAndSanitizeSeedPayload(TAGS_SEED, { priority: ['low', 'high'] })

    expect(result.details[0]).toMatchObject({ field: 'priority', expected: 'tags(max:1)' })
  })

  it('a required single-choice tags branch rejects [] on create through the required check', () => {
    const result = validateAndSanitizeSeedPayload(REQUIRED_SINGLE_SEED, { priority: [] }, { operation: 'create' })

    expect(result.requiredFieldsMissing).toContain('priority')
  })

  it('a bare string is rejected as expected array received string, never coerced', () => {
    const result = validateAndSanitizeSeedPayload(TAGS_SEED, { priority: 'low' })

    expect(result.details[0]).toMatchObject({ field: 'priority', expected: 'array', received: 'string' })
  })

  it('a multiple-choice tags branch with options accepts distinct values in received order', () => {
    const result = validateAndSanitizeSeedPayload(TAGS_SEED, { labels: ['mid', 'low'] })

    expect(result.details).toEqual([])
    expect(result.data.labels).toEqual(['mid', 'low'])
  })

  it('a free tags branch trims values and drops empty strings', () => {
    const result = validateAndSanitizeSeedPayload(TAGS_SEED, { tags: [' news ', '  ', 'tech'] })

    expect(result.details).toEqual([])
    expect(result.data.tags).toEqual(['news', 'tech'])
  })
})

describe('validateAndSanitizeSeedPayload repeater row ids', () => {
  const SEED: Seed = {
    slug: 'row_ids',
    label: 'Row ids',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_items', alias: 'items', label: 'Items', type: 'repeater', fields: [{ id: 'br_n', alias: 'name', label: 'Name', type: 'text' }] },
    ],
  }
  const generator = (id: string) => ({ uuid: () => id, isValid: (value: unknown): value is string => typeof value === 'string' })

  it('mints ids with the generator it receives, also when the schema is cached', () => {
    validateAndSanitizeSeedPayload(SEED, { items: [{ name: 'Anna' }] }, { idGenerator: generator('first') })

    const result = validateAndSanitizeSeedPayload(SEED, { items: [{ name: 'Anna' }] }, { idGenerator: generator('second') })

    expect(result.data.items).toEqual([{ _id: 'second', name: 'Anna' }])
  })

  it('leaves rows without an id when no generator is given', () => {
    const result = validateAndSanitizeSeedPayload(SEED, { items: [{ name: 'Anna' }] })

    expect(result.data.items).toStrictEqual([{ name: 'Anna' }])
  })
})

describe('required-on-update fields whose value a read withholds', () => {
  const withheld: Array<[string, Branch['policies']]> = [
    ['masked', { visibility: 'masked' }],
    ['hidden', { visibility: 'hidden' }],
    ['restricted', { classification: 'restricted' }],
  ]
  const seedWith = (policies: Branch['policies']): Seed => ({
    slug: 'people',
    label: 'Person',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_02', alias: 'secret', label: 'Secret', type: 'text', requiredOnCreate: true, requiredOnUpdate: true, policies },
    ],
  })
  const update = (policies: Branch['policies'], payload: Record<string, unknown>) =>
    validateAndSanitizeSeedPayload(seedWith(policies), payload, { operation: 'update', allowNull: true, requireAtLeastOneValidField: false })

  it.each(withheld)('an update may leave a %s field out', (_label, policies) => {
    const result = update(policies, { title: 'Renamed' })

    expect(result.details).toEqual([])
    expect(result.data).toEqual({ title: 'Renamed' })
  })

  it.each(withheld)('an update that sends a %s field as null or empty is refused', (_label, policies) => {
    const results = [update(policies, { secret: null }), update(policies, { secret: '' })]

    expect(results.map((result) => result.details.map((detail) => detail.field))).toEqual([['secret'], ['secret']])
  })

  it.each(withheld)('a create still requires a %s field', (_label, policies) => {
    const result = validateAndSanitizeSeedPayload(seedWith(policies), { title: 'New' }, { operation: 'create', requireAtLeastOneValidField: false })

    expect(result.details.map((detail) => detail.field)).toEqual(['secret'])
  })

  // Regression guard: the compiled schema is cached, and two seeds that differ only in visibility must not share it.
  // A shared required schema would fail the parse and silently drop every other submitted field.
  it('a masked field may be left out after the same seed was validated with that field visible', () => {
    const cached = (policies: Branch['policies']) => validateAndSanitizeSeedPayload(
      { ...seedWith(policies), slug: 'cached_people' },
      { title: 'Renamed' },
      { operation: 'update', allowNull: true },
    )
    cached(undefined)

    const result = cached({ visibility: 'masked' })

    expect(result.details).toEqual([])
    expect(result.data).toEqual({ title: 'Renamed' })
  })
})
