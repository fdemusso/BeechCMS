// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect, vi } from 'vitest'
import { createBeechServerClient, createBeechClient } from './index.js'
import type { BeechServerClientConfig } from '../types.js'

// The default registry types every row as `unknown`; these tests read fields off the rows.
type TestRegistry = Record<string, Record<string, unknown>>

function mockFetch(status: number, body: unknown, contentType = 'application/json', statusText = 'OK') {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText,
    headers: new Headers({ 'Content-Type': contentType }),
    json: async () => body,
  } as unknown as Response)
}

const baseConfig: BeechServerClientConfig = {
  baseUrl: 'https://api.example.com',
  secretKey: 'beech_sk_test_key',
}

describe('Server Client (@beechcms/client/server)', () => {
  it('throws error on missing or invalid configuration', () => {
    expect(() => createBeechServerClient(null as unknown as BeechServerClientConfig)).toThrow(TypeError)
    expect(() => createBeechServerClient<TestRegistry>({ baseUrl: '', secretKey: 'key' })).toThrow(/baseUrl is required/)
    expect(() => createBeechServerClient<TestRegistry>({ baseUrl: 'https://api.example.com', secretKey: '' })).toThrow(/secretKey is required/)
  })

  it('a config literal with apiKey is a type error and throws at runtime', () => {
    // @ts-expect-error apiKey was replaced by secretKey
    const legacyConfig: BeechServerClientConfig = { baseUrl: 'https://api.example.com', apiKey: 'beech_sk_test_key' }

    expect(() => createBeechServerClient(legacyConfig)).toThrow(/apiKey was removed: pass secretKey/)
  })

  it('one instance sends the same X-API-Key on list and create', async () => {
    const fetchMock = mockFetch(200, { data: [], meta: { total: 0, returned: 0, seed: 'articles' } })
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })
    const articles = client.collection('articles')

    await articles.list()
    await articles.create({ title: 'New Article' })

    const sentKeys = fetchMock.mock.calls.map(([, init]) => (init.headers as Headers).get('X-API-Key'))
    expect(sentKeys).toEqual(['beech_sk_test_key', 'beech_sk_test_key'])
  })

  it('create sends POST request with body to /:seed/add', async () => {
    const fetchMock = mockFetch(201, { data: { id: 'p_1', title: 'New Article' }, meta: { seed: 'articles' } })
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })
    const res = await client.collection('articles').create({ title: 'New Article' })
    expect(res.error).toBeNull()
    expect(res.data?.title).toBe('New Article')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/public/articles/add',
      expect.objectContaining({
        method: 'POST',
        headers: expect.any(Headers),
        body: JSON.stringify({ data: { title: 'New Article' } }),
      }),
    )
  })

  it('update sends PUT request with body to /:seed/edit/:id', async () => {
    const fetchMock = mockFetch(200, { data: { id: 'p_1', title: 'Updated' }, meta: { seed: 'articles' } })
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })
    const res = await client.collection('articles').update('p_1', { title: 'Updated' })
    expect(res.error).toBeNull()
    expect(res.data?.title).toBe('Updated')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/public/articles/edit/p_1',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.any(Headers),
        body: JSON.stringify({ data: { title: 'Updated' } }),
      }),
    )
  })

  it('create supports pre-wrapped { data: ... } without double-wrapping', async () => {
    const fetchMock = mockFetch(201, { data: { id: 'p_1', title: 'Pre-wrapped' }, meta: { seed: 'articles' } })
    const client = createBeechServerClient<{ articles: { title: string } }>({ ...baseConfig, fetch: fetchMock })
    const res = await client.collection('articles').create({ data: { title: 'Pre-wrapped' } } as unknown as Partial<{ title: string }>)
    expect(res.error).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/public/articles/add',
      expect.objectContaining({
        body: JSON.stringify({ data: { title: 'Pre-wrapped' } }),
      }),
    )
  })

  it('first() returns data null and error null when the list comes back empty', async () => {
    const fetchMock = mockFetch(200, { data: [], meta: { seed: 'articles' } })
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })

    const res = await client.collection('articles').where({ id: 'missing' }).first()

    expect(res.data).toBeNull()
    expect(res.error).toBeNull()
  })

  it('firstOrError() returns a 404 not_found problem when the list comes back empty', async () => {
    const fetchMock = mockFetch(200, { data: [], meta: { seed: 'articles' } })
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })

    const res = await client.collection('articles').where({ id: 'missing' }).firstOrError()

    expect(res.data).toBeNull()
    expect(res.error).toEqual(expect.objectContaining({ status: 404, type: 'not_found' }))
  })

  it('list rejects the removed validate option at the type level', () => {
    const query = createBeechServerClient<TestRegistry>(baseConfig).collection('articles')

    // `type-check` enforces this directive. validate never validated anything, and the RequestOptions
    // index signature would accept it silently if the option were only deleted from the type.
    // @ts-expect-error validate was removed
    const listWithValidate = () => query.list({ validate: true })

    expect(listWithValidate).toBeTypeOf('function')
  })

  it('create splits slug and status out of the input body while wrapping the rest in data', async () => {
    const fetchMock = mockFetch(201, { data: { id: 'p_1', title: 'New' }, meta: { seed: 'articles' } })
    const client = createBeechServerClient<{ articles: { title: string; slug?: string; status?: string } }>({ ...baseConfig, fetch: fetchMock })
    const res = await client.collection('articles').create({ title: 'New', slug: 'new-article', status: 'draft' })
    expect(res.error).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/public/articles/add',
      expect.objectContaining({
        body: JSON.stringify({ data: { title: 'New' }, slug: 'new-article', status: 'draft' }),
      }),
    )
  })

  it('normalizes legacy response without .data wrapper safely', async () => {
    const fetchMock = mockFetch(201, { success: true, id: 'p_legacy', slug: 'legacy-entry' })
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })
    const res = await client.collection('articles').create({ title: 'Legacy' })
    expect(res.error).toBeNull()
    expect(res.data).toEqual({ success: true, id: 'p_legacy', slug: 'legacy-entry' })
  })

  it('forwards custom RequestOptions (headers, signal, next tags)', async () => {
    const fetchMock = mockFetch(200, { data: [], meta: { total: 0, returned: 0, seed: 'posts' } })
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })
    const controller = new AbortController()
    await client.collection('posts').list({
      signal: controller.signal,
      headers: { 'X-Custom-Header': 'CustomValue' },
      next: { tags: ['posts-tag'], revalidate: 60 },
    })

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/public/posts',
      expect.objectContaining({
        signal: controller.signal,
        next: { tags: ['posts-tag'], revalidate: 60 },
      }),
    )
  })

  it('normalizes 422 Unprocessable Entity with errors array', async () => {
    const problem = {
      type: 'https://api.beechcms.com/errors/validation',
      title: 'Validation Failed',
      status: 422,
      detail: 'Invalid input fields',
      errors: [{ field: 'email', expected: 'valid email', received: 'invalid', message: 'Invalid email format' }],
    }
    const fetchMock = mockFetch(422, problem, 'application/problem+json', 'Unprocessable Entity')
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })
    const res = await client.collection('users').create({ email: 'invalid' })
    expect(res.data).toBeNull()
    expect(res.error).toEqual(problem)
    expect(res.error?.errors).toHaveLength(1)
  })

  it('encapsulates network errors with status: 0 without throwing', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('Connection timed out'))
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: fetchMock })
    const res = await client.collection('articles').create({ title: 'Test' })
    expect(res.data).toBeNull()
    expect(res.error).toEqual({
      type: 'about:blank',
      title: 'Network Error',
      status: 0,
      detail: 'Connection timed out',
    })
  })

  it('alias createBeechClient works identically to createBeechServerClient', () => {
    expect(createBeechClient).toBe(createBeechServerClient)
  })
})

describe('createBeechServerClient — schema fingerprint drift', () => {
  function revisionFetch(revision: string) {
    return vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      statusText: 'Created',
      headers: new Headers({ 'Content-Type': 'application/json', 'X-Schema-Revision': revision }),
      json: async () => ({ data: { id: 'p_1', title: 'New Article' }, meta: { seed: 'articles' } }),
    } as unknown as Response)
  }

  it('a schemaFingerprint that differs from X-Schema-Revision returns a 409 schema_drift problem', async () => {
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, schemaFingerprint: 'v2:expected', fetch: revisionFetch('v2:stale') })

    const res = await client.collection('articles').create({ title: 'New Article' })

    // No module mock: the value must come from the config, as exported by beech types generate.
    expect(res.data).toBeNull()
    expect(res.error).toMatchObject({ type: 'schema_drift', status: 409 })
  })

  it('without schemaFingerprint the drift check stays off', async () => {
    const client = createBeechServerClient<TestRegistry>({ ...baseConfig, fetch: revisionFetch('v2:anything') })

    const res = await client.collection('articles').create({ title: 'New Article' })

    expect(res.error).toBeNull()
  })
})
