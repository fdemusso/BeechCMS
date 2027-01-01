// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cacheSchema, fetchFormSchema, readCachedSchema, readCachedSchemaText } from '../core/form-schema.js'

const SOURCE = { baseUrl: 'https://cms.test//', apiKey: 'beech_pk_test', seedSlug: 'contact us' }
const ALL_FIELDS = { included: [], excluded: [] }

function answerWith(body: unknown, status = 200) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('fetchFormSchema', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('requests the public schema of the seed with the API key', async () => {
    const fetchMock = answerWith({ slug: 'contact us', branches: [] })

    await fetchFormSchema(SOURCE, ALL_FIELDS)

    expect(fetchMock).toHaveBeenCalledWith('https://cms.test/api/v1/public/contact%20us/schema', {
      headers: { 'X-API-Key': 'beech_pk_test' },
    })
  })

  it('picks the control of each branch from its type, its alias and its options', async () => {
    const cases = [
      { branch: { alias: 'contact', type: 'email' }, expected: 'email' },
      { branch: { alias: 'email', type: 'text' }, expected: 'email' },
      { branch: { alias: 'cv', type: 'file' }, expected: 'file' },
      { branch: { alias: 'age', type: 'number', options: ['1', '2'] }, expected: 'number' },
      { branch: { alias: 'topics', type: 'tags', options: ['a', 'b'] }, expected: 'select' },
      { branch: { alias: 'topics', type: 'tags', options: [] }, expected: 'string' },
      { branch: { alias: 'bio', type: 'richtext' }, expected: 'text' },
      { branch: { alias: 'message', type: 'text' }, expected: 'text' },
      { branch: { alias: 'city', type: 'text' }, expected: 'string' },
    ]
    answerWith({ slug: 'contact', branches: cases.map(({ branch }) => branch) })

    const schema = await fetchFormSchema(SOURCE, ALL_FIELDS)

    expect(schema?.branches.map((branch) => branch.type)).toEqual(cases.map(({ expected }) => expected))
  })

  it('keeps the included fields and leaves out the excluded ones, which win over an inclusion', async () => {
    answerWith({ slug: 'contact', branches: [{ alias: 'name' }, { alias: 'phone' }, { alias: 'notes' }] })

    const schema = await fetchFormSchema(SOURCE, { included: ['name', 'phone'], excluded: ['phone'] })

    expect(schema?.branches.map((branch) => branch.alias)).toEqual(['name'])
  })

  it('returns null for an answer without a branch list', async () => {
    answerWith({ slug: 'contact' })

    const schema = await fetchFormSchema(SOURCE, ALL_FIELDS)

    expect(schema).toBeNull()
  })

  it('rejects when the server answers with an error status', async () => {
    answerWith({}, 404)

    await expect(fetchFormSchema(SOURCE, ALL_FIELDS)).rejects.toThrow('404')
  })
})

describe('readCachedSchema', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  it('returns the schema cacheSchema stored for the same seed only', () => {
    const schema = { slug: 'contact', branches: [] }
    cacheSchema('contact', schema)

    const cached = readCachedSchema('contact')

    expect(cached).toEqual(schema)
    expect(readCachedSchema('careers')).toBeNull()
  })

  it('returns null for a stored text that is not JSON, which readCachedSchemaText still reports', () => {
    window.sessionStorage.setItem('beech_schema_contact', '{broken')

    const cached = readCachedSchema('contact')

    expect(cached).toBeNull()
    expect(readCachedSchemaText('contact')).toBe('{broken')
  })
})
