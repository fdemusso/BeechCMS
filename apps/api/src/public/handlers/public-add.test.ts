// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { defineSeed, generateTimeTrapToken } from '@beechcms/core'
import { createBeechApp } from '../../factory'
import { __resetSeedRegistryCache } from '../../shared/services/cache/seed-registry-cache'
import { StaticContentRepository } from '../../../test/mocks/static-content.repository'
import { StaticIdempotencyRepository } from '../../../test/mocks/static-idempotency.repository'
import { StaticAutomationRepository } from '../../../test/mocks/static-automation.repository'
import { TEST_SEEDS, TEST_ENV, TEST_PUBLISHABLE_KEY, TEST_SECRET_KEY, TEST_TIME_TRAP_SECRET } from '../../../test/fixtures'
import { FixedClock } from '@beechcms/testing'

// Frozen: token age is decided by the t0 each test stamps, never by how fast the machine is.
const clock = new FixedClock(Date.UTC(2026, 0, 1))

describe('publicAddHandler Quarantine & Security Integration', () => {
  let app: ReturnType<typeof createBeechApp>

  beforeEach(() => {
    __resetSeedRegistryCache()
    app = createBeechApp({
      authProviders: { clock },
      seeds: TEST_SEEDS,
      repository: new StaticContentRepository(TEST_SEEDS),
      idempotencyRepository: new StaticIdempotencyRepository(),
      automationRepository: new StaticAutomationRepository(),
    })
  })

  it('a seed with no public flag answers the same 404 seed-not-found as an unknown seed and stores nothing', async () => {
    const repository = new StaticContentRepository(TEST_SEEDS)
    const privateApp = createBeechApp({ authProviders: { clock }, seeds: TEST_SEEDS, repository })
    const privateSeed = TEST_SEEDS.find((seed) => seed.slug === 'documentation')!
    const post = (slug: string) => privateApp.request(`/api/v1/public/${slug}/add`, {
      method: 'POST',
      headers: { 'X-API-Key': TEST_SECRET_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { title: 'Nope' } }),
    }, TEST_ENV)
    const unknown = await post('ghost')
    const unknownBody = await unknown.json<{ type: string; title: string; detail: string }>()

    const response = await post(privateSeed.slug)

    expect(response.status).toBe(404)
    expect(unknown.status).toBe(404)
    const body = await response.json<{ type: string; title: string; detail: string }>()
    expect(body.type).toBe(unknownBody.type)
    expect(body.title).toBe(unknownBody.title)
    expect(body.detail.replace(privateSeed.slug, '<requested>')).toBe(unknownBody.detail.replace('ghost', '<requested>'))
    expect((await repository.findMany(privateSeed, {})).total).toBe(0)
  })

  describe('Confidential Data & Access Policies on Public Add', () => {
    const leadsSeed = {
      slug: 'leads',
      label: 'Lead',
      displayNameAlias: 'name',
      allowPublicPost: true,
      defaultPublicStatus: 'draft',
      branches: [
        { id: 'br_01', alias: 'name', label: 'Name', type: 'text', policies: { classification: 'public' } },
        { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential' } },
        { id: 'br_03', alias: 'internal_score', label: 'Internal Score', type: 'number', policies: { classification: 'internal' } },
        { id: 'br_04', alias: 'pin_hash', label: 'PIN Hash', type: 'text', policies: { classification: 'restricted' } },
        { id: 'br_05', alias: 'private_flag', label: 'Private Flag', type: 'text', policies: { public: false } },
      ],
    } as any

    it('accepts confidential fields on submission and passes cleartext values to AutomationRunner', async () => {
      const mockAutomationRunner = {
        run: vi.fn().mockResolvedValue({ success: true }),
      }
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository: new StaticContentRepository([leadsSeed]),
        idempotencyRepository: new StaticIdempotencyRepository(),
        automationRepository: new StaticAutomationRepository(),
        automationRunner: mockAutomationRunner as any,
      })

      const t0 = clock.nowSeconds() - 2
      const token = await generateTimeTrapToken(TEST_TIME_TRAP_SECRET, clock, t0)

      const res = await testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: {
          'X-API-Key': TEST_SECRET_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          data: {
            name: 'Jane Doe',
            email: 'jane@example.com',
          },
          _timeTrapToken: token,
        }),
      }, TEST_ENV)

      expect(res.status).toBe(201)
      const body = await res.json<{ success: boolean; id: string; slug: string }>()
      expect(body.success).toBe(true)
      expect(body.id).toBeDefined()

      expect(mockAutomationRunner.run).toHaveBeenCalledWith({
        seedSlug: 'leads',
        event: 'create',
        entry: expect.objectContaining({
          id: body.id,
          slug: body.slug,
          status: 'draft',
          name: 'Jane Doe',
          email: 'jane@example.com',
        }),
      })
    })

    it('answers with the stored row, including its timestamps', async () => {
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository: new StaticContentRepository([leadsSeed]),
        idempotencyRepository: new StaticIdempotencyRepository(),
        automationRepository: new StaticAutomationRepository(),
      })

      const res = await testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: { 'X-API-Key': TEST_SECRET_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Stored Lead' }),
      }, TEST_ENV)

      expect(res.status).toBe(201)
      const body = await res.json<{ id: string; data: Record<string, unknown> }>()
      expect(body.data).toMatchObject({
        id: body.id,
        status: 'draft',
        name: 'Stored Lead',
        created_at: expect.any(Number),
        updated_at: expect.any(Number),
      })
    })

    it('stores a confidential field sent with the secret key and leaves it out of the response', async () => {
      const repository = new StaticContentRepository([leadsSeed])
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository,
        idempotencyRepository: new StaticIdempotencyRepository(),
        automationRepository: new StaticAutomationRepository(),
      })

      const res = await testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: { 'X-API-Key': TEST_SECRET_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Jane Doe', email: 'jane@example.com' }),
      }, TEST_ENV)

      expect(res.status).toBe(201)
      const body = await res.json<{ id: string; data: Record<string, unknown> }>()
      expect(body.data).not.toHaveProperty('email')
      // The static repository keeps what the handler wrote, before any at-rest encryption.
      expect(await repository.findById(leadsSeed, body.id)).toMatchObject({ email: 'jane@example.com' })
    })

    it('replays with only id and slug when the entry cannot be read back, and creates nothing', async () => {
      const repository = new StaticContentRepository([leadsSeed])
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository,
        idempotencyRepository: new StaticIdempotencyRepository(),
        automationRepository: new StaticAutomationRepository(),
      })
      const submit = () => testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: { 'X-API-Key': TEST_SECRET_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'gone-entry' },
        body: JSON.stringify({ name: 'Gone Lead' }),
      }, TEST_ENV)
      const first = await submit()
      expect(first.status).toBe(201)
      const { id, slug } = await first.json<{ id: string; slug: string }>()
      await repository.softDelete(leadsSeed, id)

      const response = await submit()

      expect(response.status).toBe(201)
      const body = await response.json<{ data: Record<string, unknown> }>()
      expect(body.data).toEqual({ id, slug })
      expect((await repository.findMany(leadsSeed, {})).total).toBe(1)
    })

    it('rejects internal and restricted fields with HTTP 422 Problem Details', async () => {
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository: new StaticContentRepository([leadsSeed]),
        idempotencyRepository: new StaticIdempotencyRepository(),
        automationRepository: new StaticAutomationRepository(),
      })

      const t0 = clock.nowSeconds() - 2
      const token = await generateTimeTrapToken(TEST_TIME_TRAP_SECRET, clock, t0)

      const res = await testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: {
          'X-API-Key': TEST_SECRET_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          data: {
            name: 'Jane Doe',
            internal_score: 99,
            pin_hash: 'secret-hash',
          },
          _timeTrapToken: token,
        }),
      }, TEST_ENV)

      expect(res.status).toBe(422)
      const body = await res.json<{ type: string; title: string; detail: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/sensitive-field-write')
      expect(body.title).toBe('Unprocessable Entity')
      expect(body.detail).toBe('Cannot write internal/restricted fields: internal_score, pin_hash')
    })

    it('rejects explicit public: false fields with HTTP 422 Problem Details', async () => {
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository: new StaticContentRepository([leadsSeed]),
        idempotencyRepository: new StaticIdempotencyRepository(),
        automationRepository: new StaticAutomationRepository(),
      })

      const t0 = clock.nowSeconds() - 2
      const token = await generateTimeTrapToken(TEST_TIME_TRAP_SECRET, clock, t0)

      const res = await testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: {
          'X-API-Key': TEST_SECRET_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          data: {
            name: 'Jane Doe',
            private_flag: 'forbidden',
          },
          _timeTrapToken: token,
        }),
      }, TEST_ENV)

      expect(res.status).toBe(422)
      const body = await res.json<{ type: string; title: string; detail: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/sensitive-field-write')
      expect(body.detail).toBe('Cannot write internal/restricted fields: private_flag')
    })

    it('allows authenticated write with X-API-Key to bypass Time-Trap and return enriched single payload', async () => {
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository: new StaticContentRepository([leadsSeed]),
        idempotencyRepository: new StaticIdempotencyRepository(),
        automationRepository: new StaticAutomationRepository(),
      })

      const res = await testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: {
          'X-API-Key': TEST_SECRET_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Direct Server Lead',
          email: 'server@example.com',
        }),
      }, TEST_ENV)

      expect(res.status).toBe(201)
      const body = await res.json<{ success: boolean; id: string; slug: string; data: Record<string, unknown>; meta: { seed: string } }>()
      expect(body.success).toBe(true)
      expect(body.id).toBeDefined()
      expect(body.slug).toBeDefined()
      expect(body.data).toBeDefined()
      expect(body.data.name).toBe('Direct Server Lead')
      expect(body.meta.seed).toBe('leads')
    })

    it('rejects POST /add when an invalid X-API-Key is provided', async () => {
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository: new StaticContentRepository([leadsSeed]),
      })

      const res = await testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: {
          'X-API-Key': 'wrong-key',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Hacker',
        }),
      }, TEST_ENV)

      expect(res.status).toBe(401)
      const body = await res.json<{ type: string; status: number }>()
      expect(body.type).toBe('https://beechcms.dev/problems/public-api-key-unauthorized')
      expect(body.status).toBe(401)
    })

    it('rejects POST /add with 403 secret-key-required when the publishable key is sent', async () => {
      const repository = new StaticContentRepository([leadsSeed])
      const testApp = createBeechApp({
        authProviders: { clock },
        seeds: [leadsSeed],
        repository,
      })

      const res = await testApp.request('/api/v1/public/leads/add', {
        method: 'POST',
        headers: {
          'X-API-Key': TEST_PUBLISHABLE_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Browser Lead',
        }),
      }, TEST_ENV)

      expect(res.status).toBe(403)
      const body = await res.json<{ type: string; status: number }>()
      expect(body.type).toBe('https://beechcms.dev/problems/public-api-secret-key-required')
      const stored = await repository.findMany(leadsSeed, {})
      expect(stored.total).toBe(0)
    })
  })

  describe('Access and status by caller', () => {
    // Readable but closed to anonymous submissions: public for another operation, so it is not hidden as unknown.
    const readOnlySeed = defineSeed({
      slug: 'catalog',
      label: 'Catalog',
      displayNameAlias: 'title',
      allowPublicRead: true,
      branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }],
    })
    const accessApp = () => createBeechApp({
      authProviders: { clock },
      seeds: [...TEST_SEEDS, readOnlySeed],
      repository: new StaticContentRepository([...TEST_SEEDS, readOnlySeed]),
      idempotencyRepository: new StaticIdempotencyRepository(),
      automationRepository: new StaticAutomationRepository(),
    })

    async function post(path: string, headers: Record<string, string>, body: Record<string, unknown>) {
      return accessApp().request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }, TEST_ENV)
    }

    it('answers an anonymous submission to a seed without allowPublicPost with 403 operation-not-allowed', async () => {
      const token = await generateTimeTrapToken(TEST_TIME_TRAP_SECRET, clock, clock.nowSeconds() - 2)

      const res = await post('/api/v1/public/catalog/add', {}, { data: { title: 'Nope' }, _timeTrapToken: token })

      expect(res.status).toBe(403)
      const body = await res.json<{ type: string }>()
      expect(body.type).toBe('https://beechcms.dev/problems/operation-not-allowed')
    })

    it('lets the secret key create an entry on a seed without allowPublicPost', async () => {
      const res = await post('/api/v1/public/catalog/add', { 'X-API-Key': TEST_SECRET_KEY }, { data: { title: 'From the server' } })

      expect(res.status).toBe(201)
      const body = await res.json<{ data: { status: string } }>()
      expect(body.data.status).toBe('published')
    })

    it('stores an anonymous submission as draft and ignores a status in the body', async () => {
      const token = await generateTimeTrapToken(TEST_TIME_TRAP_SECRET, clock, clock.nowSeconds() - 2)

      const res = await post('/api/v1/public/posts/add', {}, { data: { title: 'Anon post' }, _timeTrapToken: token, status: 'published' })

      expect(res.status).toBe(201)
      const body = await res.json<{ data: { status: string } }>()
      expect(body.data.status).toBe('draft')
    })
  })
})

