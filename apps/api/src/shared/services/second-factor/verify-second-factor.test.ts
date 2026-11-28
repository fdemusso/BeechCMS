// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import {
  MFA_VERIFY_ATTEMPT_LIMIT,
  MfaCiphertextError,
  MfaNotConfiguredError,
  type ActivityActor,
  type ActivityLogEntry,
  type MfaVerifyResult,
} from '@beechcms/core'
import type { AppEnv } from '../../../types'
import { verifySecondFactor, type SecondFactorResult } from './verify-second-factor'

const ACTOR: ActivityActor = { id: 'user-2fa-1', email: 'ada@example.com', name: 'Ada Lovelace' }
const CODE = '123456'
const BLOCKED_RETRY_SECONDS = 17

describe('verifySecondFactor', () => {
  let recorded: ActivityLogEntry[]
  let ipChecks: string[]
  let accountChecks: string[]
  let ipAllowed: boolean
  let verifyCode: ReturnType<typeof vi.fn>
  let unexpectedError: unknown

  beforeEach(() => {
    recorded = []
    ipChecks = []
    accountChecks = []
    ipAllowed = true
    verifyCode = vi.fn()
    unexpectedError = null
  })

  async function run(): Promise<{ response: Response; result: SecondFactorResult | null }> {
    const limiters = {
      getLimiter: (name: string) => ({
        checkLimit: async (key: string) => {
          if (name === 'mfaVerify') {
            ipChecks.push(key)
            return ipAllowed ? { isAllowed: true } : { isAllowed: false, retryAfterSeconds: BLOCKED_RETRY_SECONDS }
          }
          accountChecks.push(key)
          return { isAllowed: true }
        },
      }),
    }
    let result: SecondFactorResult | null = null
    const app = new Hono<AppEnv>()
    app.onError((error, context) => {
      unexpectedError = error
      return context.text('error', 500)
    })
    app.use('*', async (context, next) => {
      context.set('rateLimiters', limiters as unknown as AppEnv['Variables']['rateLimiters'])
      context.set('mfaService', { verifyCode } as unknown as AppEnv['Variables']['mfaService'])
      context.set('activityLogger', { log: async (entry: ActivityLogEntry) => { recorded.push(entry) } } as unknown as AppEnv['Variables']['activityLogger'])
      await next()
    })
    app.get('/', async (context) => {
      result = await verifySecondFactor(context, ACTOR, CODE, 'login')
      return context.json({ ok: true })
    })
    const response = await app.request('/', { headers: { 'cf-connecting-ip': '203.0.113.9' } }, {})
    return { response, result }
  }

  it("'ok' from verifyCode yields ok and records nothing", async () => {
    verifyCode.mockResolvedValue('ok' satisfies MfaVerifyResult)

    const { response, result } = await run()

    expect(response.status).toBe(200)
    expect(result).toEqual({ outcome: 'ok' })
    expect(recorded).toEqual([])
  })

  it('a blocked IP limiter yields rate-limited with its retry value and verifyCode is not called', async () => {
    ipAllowed = false

    const { response, result } = await run()

    expect(response.status).toBe(200)
    expect(result).toEqual({ outcome: 'rate-limited', retryAfterSeconds: BLOCKED_RETRY_SECONDS })
    expect(verifyCode).not.toHaveBeenCalled()
  })

  it('the account limiter is keyed by the user id', async () => {
    verifyCode.mockResolvedValue('ok' satisfies MfaVerifyResult)

    const { response } = await run()

    expect(response.status).toBe(200)
    expect(accountChecks).toEqual([ACTOR.id])
    expect(ipChecks).toEqual(['203.0.113.9'])
  })

  it("'invalid' yields invalid and records exactly one failure entry", async () => {
    verifyCode.mockResolvedValue('invalid' satisfies MfaVerifyResult)

    const { response, result } = await run()

    expect(response.status).toBe(200)
    expect(result).toEqual({ outcome: 'invalid' })
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({ action: 'login_failed', details: { reason: 'wrong-code' } })
  })

  it("'not-active' yields invalid and records nothing", async () => {
    verifyCode.mockResolvedValue('not-active' satisfies MfaVerifyResult)

    const { response, result } = await run()

    expect(response.status).toBe(200)
    expect(result).toEqual({ outcome: 'invalid' })
    expect(recorded).toEqual([])
  })

  it("'locked' yields rate-limited with the window length as retryAfterSeconds and records nothing", async () => {
    verifyCode.mockResolvedValue('locked' satisfies MfaVerifyResult)

    const { response, result } = await run()

    expect(response.status).toBe(200)
    expect(result).toEqual({ outcome: 'rate-limited', retryAfterSeconds: MFA_VERIFY_ATTEMPT_LIMIT.windowSeconds })
    expect(recorded).toEqual([])
  })

  it.each([
    ['MfaNotConfiguredError', new MfaNotConfiguredError()],
    ['MfaCiphertextError', new MfaCiphertextError()],
  ])('%s yields unavailable', async (_name, error) => {
    verifyCode.mockRejectedValue(error)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { response, result } = await run()

    expect(response.status).toBe(200)
    expect(result).toEqual({ outcome: 'unavailable' })
    consoleError.mockRestore()
  })

  it('any other error rejects the promise', async () => {
    const failure = new Error('database down')
    verifyCode.mockRejectedValue(failure)

    const { response } = await run()

    expect(response.status).toBe(500)
    expect(unexpectedError).toBe(failure)
  })
})
