// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.

import { describe, it, expect } from 'vitest'
import { defineSeed } from '@beechcms/core'
import { createBeechApp } from '../src/factory'
import { StaticContentRepository } from './mocks/static-content.repository'
import { StaticAutomationRepository } from './mocks/static-automation.repository'
import { TEST_ENV, TEST_PUBLISHABLE_KEY, TEST_SECRET_KEY } from './fixtures'
import { createBeechBrowserClient } from '../../../packages/client/src/browser/index.js'
import { createBeechServerClient } from '../../../packages/client/src/server/index.js'

describe('End-to-End: @beechcms/client SDK with Real BeechCMS API Engine', () => {
  const articlesSeed = defineSeed({
    slug: 'articles',
    label: 'Articles',
    displayNameAlias: 'title',
    allowPublicRead: true,
    allowPublicPost: true,
    allowPublicEdit: true,
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { classification: 'public' } },
      { id: 'br_02', alias: 'category', label: 'Category', type: 'text', policies: { classification: 'public' } },
      { id: 'br_03', alias: 'views', label: 'Views', type: 'number', policies: { classification: 'public' } },
    ],
  })

  const initialArticles = [
    {
      id: 'a0000000-0000-4000-8000-000000000001',
      slug: 'intro-to-beech',
      status: 'published',
      title: 'Introduction to BeechCMS',
      category: 'technology',
      views: 150,
      created_at: 1000,
      updated_at: 1000,
    },
    {
      id: 'a0000000-0000-4000-8000-000000000002',
      slug: 'advanced-patterns',
      status: 'published',
      title: 'Advanced Edge Patterns',
      category: 'architecture',
      views: 320,
      created_at: 2000,
      updated_at: 2000,
    },
  ]

  const repo = new StaticContentRepository([articlesSeed])
  repo.load('articles', [...initialArticles])

  const app = createBeechApp({
    seeds: [articlesSeed],
    repository: repo,
    automationRepository: new StaticAutomationRepository(),
  })

  // Bridge client requests to Hono app in-memory
  const appFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url
    return app.request(url, init as any, TEST_ENV)
  }

  interface Article {
    id: string
    slug: string
    title: string
    category: string
    views: number
    status: string
  }

  interface AppRegistry {
    articles: Article
  }

  describe('Browser Client (@beechcms/client/browser)', () => {
    const browserClient = createBeechBrowserClient<AppRegistry>({
      baseUrl: 'https://api.beechcms.local',
      publishableKey: TEST_PUBLISHABLE_KEY,
      fetch: appFetch,
    })

    it('lists published articles with filters and sort', async () => {
      const result = await browserClient.collection('articles')
        .where({ category: { eq: 'technology' } })
        .list()

      expect(result.error).toBeNull()
      expect(result.data).toHaveLength(1)
      expect(result.data![0].slug).toBe('intro-to-beech')
      expect(result.meta!.seed).toBe('articles')
    })

    it('fetches a single article by slug', async () => {
      const result = await browserClient.collection('articles').where({ slug: 'advanced-patterns' }).first()
      expect(result.error).toBeNull()
      expect(result.data!.title).toBe('Advanced Edge Patterns')
      expect(result.data!.views).toBe(320)
    })

    it('fetches a single article by UUID', async () => {
      const result = await browserClient.collection('articles').where({ id: 'a0000000-0000-4000-8000-000000000001' }).first()
      expect(result.error).toBeNull()
      expect(result.data!.slug).toBe('intro-to-beech')
    })

    it('returns data null and error null for a missing article on first()', async () => {
      const result = await browserClient.collection('articles').where({ slug: 'non-existent' }).first()
      expect(result.data).toBeNull()
      expect(result.error).toBeNull()
    })

    it('returns an RFC 9457 problem on missing article without throwing on firstOrError()', async () => {
      const result = await browserClient.collection('articles').where({ slug: 'non-existent' }).firstOrError()
      expect(result.data).toBeNull()
      expect(result.error).toBeDefined()
      expect(result.error!.status).toBe(404)
    })
  })

  describe('Server Client (@beechcms/client/server)', () => {
    const serverClient = createBeechServerClient<AppRegistry>({
      baseUrl: 'https://api.beechcms.local',
      secretKey: TEST_SECRET_KEY,
      fetch: appFetch,
    })

    it('creates content using flat payload and bypasses Time-Trap anti-bot via BEECH_SECRET_KEY', async () => {
      const result = await serverClient.collection('articles').create({
        title: 'Brand New Post',
        slug: 'brand-new-post',
        category: 'news',
        views: 10,
        status: 'published',
      })

      expect(result.error).toBeNull()
      expect(result.data!.id).toBeDefined()
      expect(result.data!.title).toBe('Brand New Post')
    })

    it('updates content using flat payload and receives the updated entity in result.data', async () => {
      const result = await serverClient.collection('articles').update(
        'a0000000-0000-4000-8000-000000000002',
        {
          title: 'Advanced Edge Patterns (Updated Edition)',
          views: 999,
        },
      )

      expect(result.error).toBeNull()
      expect(result.data!.title).toBe('Advanced Edge Patterns (Updated Edition)')
      expect(result.data!.views).toBe(999)
    })

    it('returns 401 Unauthorized when invalid API key is provided on server operations', async () => {
      const unauthorizedClient = createBeechServerClient<AppRegistry>({
        baseUrl: 'https://api.beechcms.local',
        secretKey: 'invalid-secret-key',
        fetch: appFetch,
      })

      const result = await unauthorizedClient.collection('articles').create({
        title: 'Malicious Post',
      })

      expect(result.data).toBeNull()
      expect(result.error).toBeDefined()
      expect(result.error!.status).toBe(401)
    })
  })
})
