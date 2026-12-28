// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import { Hono } from 'hono'
import { CollectingExecutionContext, FixedClock } from '@beechcms/testing'
import { passwordResetApp } from './index'

vi.mock('../../shared/email', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendPasswordChangedEmail: vi.fn().mockResolvedValue(undefined),
  resolveEmailLocale: () => 'en',
}))

const FIXED_NOW_MS = Date.UTC(2026, 0, 1)

function buildApp() {
  const app = new Hono()
  const passwordResetTokenRepository = {
    findValidByHashWithEmail: vi.fn().mockResolvedValue({ id: 'prt-1', userId: 'u1', email: 'known@beechcms.com' }),
    redeem: vi.fn().mockResolvedValue(true),
  }
  const rateLimiters = {
    getLimiter: () => ({ checkLimit: vi.fn().mockResolvedValue({ isAllowed: true }) }),
  }
  const passwordAttemptGuard = { clear: vi.fn().mockResolvedValue(undefined) }

  app.use('*', async (c, next) => {
    c.set('passwordResetTokenRepository' as never, passwordResetTokenRepository)
    c.set('rateLimiters' as never, rateLimiters)
    c.set('clock' as never, new FixedClock(FIXED_NOW_MS))
    c.set('mfaService' as never, { getStatus: vi.fn().mockResolvedValue('none') })
    c.set('hashProvider' as never, { hash: vi.fn().mockResolvedValue('hashed-password') })
    c.set('passwordAttemptGuard' as never, passwordAttemptGuard)
    await next()
  })
  app.route('/', passwordResetApp)

  return { app, passwordResetTokenRepository, passwordAttemptGuard }
}

function postReset(app: Hono): Promise<Response> {
  return app.request(
    '/auth/reset-password',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'plain-token', password: 'a-valid-password' }),
    },
    { RESEND_API_KEY: 'test-key', ENV: 'test' },
    new CollectingExecutionContext(),
  ) as Promise<Response>
}

describe('resetPassword', () => {
  it('validates and redeems the token against the injected clock', async () => {
    const { app, passwordResetTokenRepository } = buildApp()

    const response = await app.request(
      '/auth/reset-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'plain-token', password: 'a-valid-password' }),
      },
      { RESEND_API_KEY: 'test-key', ENV: 'test' },
      new CollectingExecutionContext(),
    )

    expect(response.status).toBe(200)
    const nowSeconds = FIXED_NOW_MS / 1000
    expect(passwordResetTokenRepository.findValidByHashWithEmail).toHaveBeenCalledWith(expect.any(String), nowSeconds)
    expect(passwordResetTokenRepository.redeem).toHaveBeenCalledWith(expect.objectContaining({ nowTimestamp: nowSeconds }))
  })

  it('clears the password attempt window of the token owner once the token is redeemed', async () => {
    const { app, passwordAttemptGuard } = buildApp()

    const response = await postReset(app)

    expect(response.status).toBe(200)
    expect(passwordAttemptGuard.clear).toHaveBeenCalledWith('known@beechcms.com')
  })

  it('leaves the password attempt window alone when the redeem loses the race', async () => {
    const { app, passwordResetTokenRepository, passwordAttemptGuard } = buildApp()
    passwordResetTokenRepository.redeem.mockResolvedValue(false)

    const response = await postReset(app)

    expect(response.status).toBe(400)
    expect(passwordAttemptGuard.clear).not.toHaveBeenCalled()
  })
})
