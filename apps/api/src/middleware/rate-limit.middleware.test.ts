// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { describe, it, expect, vi } from 'vitest'
import { Hono } from 'hono'
import type { Env } from '../types'
import { rateLimiterMiddleware, buildDefaultRegistry, type RateLimiterName, type IRateLimiterRegistry } from './rate-limit.middleware'

describe('rateLimiterMiddleware', () => {
  it('injects a registry into context and forwards to handler', async () => {
    const app = new Hono()
    app.use('*', rateLimiterMiddleware())
    app.get('/test', (c) => c.text('ok'))

    const res = await app.request('/test', undefined, { ENV: 'development' })
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('ok')
  })

  it('works without any env bindings in any environment', async () => {
    for (const env of ['development', 'test', 'production'] as const) {
      const app = new Hono()
      app.use('*', rateLimiterMiddleware())
      app.get('/test', (c) => c.text('ok'))

      const res = await app.request('/test', undefined, { ENV: env })
      expect(res.status).toBe(200)
    }
  })

  it('uses the injected override registry when provided', async () => {
    let called = false
    const fakeRegistry = {
      getLimiter: (_name: RateLimiterName) => ({
        checkLimit: async (_key: string) => {
          called = true
          return { isAllowed: true as const }
        },
      }),
    }

    const app = new Hono()
    app.use('*', rateLimiterMiddleware({ registry: fakeRegistry }))
    app.get('/test', async (c) => {
      await ((c as any).get('rateLimiters') as IRateLimiterRegistry).getLimiter('login').checkLimit('x')
      return c.text('ok')
    })

    const res = await app.request('/test')
    expect(res.status).toBe(200)
    expect(called).toBe(true)
  })
})

describe('buildDefaultRegistry', () => {
  const expectedLimiters: RateLimiterName[] = [
    'login',
    'loginAccount',
    'tokenRefresh',
    'forgotPassword',
    'forgotPasswordAccount',
    'resetPassword',
    'publicApiRead',
    'publicApiWrite',
    'mfaVerify',
    'mfaVerifyAccount',
    'reauth',
    'reauthAccount',
    'emailChangeAccount',
  ]

  it('provides a limiter for every configured name', () => {
    const registry = buildDefaultRegistry()
    for (const name of expectedLimiters) {
      expect(registry.getLimiter(name)).toBeDefined()
    }
  })

  it('returns distinct limiter instances per name', () => {
    const registry = buildDefaultRegistry()
    const login = registry.getLimiter('login')
    const loginAccount = registry.getLimiter('loginAccount')
    expect(login).not.toBe(loginAccount)
  })

  it('resetAll clears all bucket states without throwing', () => {
    const registry = buildDefaultRegistry()
    expect(() => registry.resetAll?.()).not.toThrow()
  })

  it('limiters are functional and allow initial requests', async () => {
    const registry = buildDefaultRegistry()
    const result = await registry.getLimiter('login').checkLimit('1.2.3.4')
    expect(result.isAllowed).toBe(true)
    expect(result.limit).toBeDefined()
    expect(result.remaining).toBeDefined()
  })

  it.each(['mfaVerify', 'mfaVerifyAccount'] as const)('%s refuses the sixth immediate request for one key', async (name) => {
    const limiter = buildDefaultRegistry().getLimiter(name)

    const results = []
    for (let attempt = 0; attempt < 6; attempt++) {
      results.push((await limiter.checkLimit('key')).isAllowed)
    }

    expect(results).toEqual([true, true, true, true, true, false])
  })

  it('wraps login binding into CloudflareRateLimiter with periodSeconds: 60 and failClosed: true', async () => {
    const mockBinding = { limit: vi.fn().mockResolvedValue({ success: false }) }
    const registry = buildDefaultRegistry({ LOGIN_RATE_LIMITER: mockBinding as unknown as RateLimit } as unknown as Env)
    const limiter = registry.getLimiter('login')

    const result = await limiter.checkLimit('1.2.3.4')

    expect(result.isAllowed).toBe(false)
    expect(result.retryAfterSeconds).toBe(60)
  })

  it('wraps publicRead binding into CloudflareRateLimiter with failClosed: false failing open on error', async () => {
    const mockBinding = { limit: vi.fn().mockRejectedValue(new Error('Cloudflare error')) }
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const registry = buildDefaultRegistry({ PUBLIC_READ_RATE_LIMITER: mockBinding as unknown as RateLimit } as unknown as Env)
    const limiter = registry.getLimiter('publicApiRead')

    const result = await limiter.checkLimit('1.2.3.4')

    expect(result.isAllowed).toBe(true)
    warnSpy.mockRestore()
  })

  it('DISABLE_RATE_LIMITS=true under ENV=development lets every request through', async () => {
    const limiter = buildDefaultRegistry({ ENV: 'development', DISABLE_RATE_LIMITS: 'true' } as Env).getLimiter('login')

    const results = []
    for (let attempt = 0; attempt < 50; attempt++) {
      results.push((await limiter.checkLimit('1.2.3.4')).isAllowed)
    }

    expect(results.every(Boolean)).toBe(true)
  })

  it.each(['production', 'test', undefined])('ignores DISABLE_RATE_LIMITS when ENV is %s', async (envName) => {
    const limiter = buildDefaultRegistry({ ENV: envName, DISABLE_RATE_LIMITS: 'true' } as Env).getLimiter('mfaVerify')

    const results = []
    for (let attempt = 0; attempt < 6; attempt++) {
      results.push((await limiter.checkLimit('key')).isAllowed)
    }

    expect(results).toEqual([true, true, true, true, true, false])
  })
})
