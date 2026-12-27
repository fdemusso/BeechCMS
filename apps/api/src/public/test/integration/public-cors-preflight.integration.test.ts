// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * CORS preflight — integration tier.
 * A browser drops a cross-origin request when the preflight answer omits one of its headers, so no server-side
 * test of the route itself can notice. Each case asks for the headers a client package really sends.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../factory'
import { __resetSeedRegistryCache } from '../../../shared/services/cache/seed-registry-cache'

const SITE_ORIGIN = 'https://www.example.com'

const CLIENT_REQUESTS = [
  {
    client: 'the forms-react submission',
    path: '/api/v1/public/posts/add',
    method: 'POST',
    headers: ['content-type', 'x-api-key', 'x-time-trap'],
  },
  {
    client: 'the search-client index revalidation',
    path: '/api/v1/public/search/index/posts/vectors.bin',
    method: 'GET',
    headers: ['if-none-match', 'x-api-key'],
  },
  {
    client: 'the client SDK write',
    path: '/api/v1/public/posts/add',
    method: 'POST',
    headers: ['content-type', 'idempotency-key', 'x-api-key'],
  },
  {
    client: 'the dashboard layout save',
    path: '/api/dashboard/layout',
    method: 'PUT',
    headers: ['authorization', 'content-type', 'if-match', 'if-none-match'],
  },
]

describe('CORS preflight — integration', () => {
  let harness: TestHarness
  let browser: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
      env: { ENV: 'production', CORS_ORIGINS: SITE_ORIGIN },
    })
    browser = harness.anonymous()
  })

  it.each(CLIENT_REQUESTS)('allows every header of $client from a listed origin', async ({ path, method, headers }) => {
    const response = await browser.request(path, {
      method: 'OPTIONS',
      headers: {
        Origin: SITE_ORIGIN,
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': headers.join(','),
      },
    })

    expect(response.status).toBe(204)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(SITE_ORIGIN)
    const allowed = (response.headers.get('Access-Control-Allow-Headers') ?? '').toLowerCase().split(',')
    expect(headers.filter((header) => !allowed.includes(header))).toEqual([])
  })
})
