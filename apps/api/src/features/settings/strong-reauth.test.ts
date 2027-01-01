// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import {
  MFA_VERIFY_ATTEMPT_LIMIT,
  MfaNotConfiguredError,
  type ActivityLogEntry,
  type MfaStatus,
  type MfaVerifyResult,
  type PasswordAttemptDecision,
  type RefreshTokenRecord,
  type UserRecord,
} from '@beechcms/core'
import type { AppEnv } from '../../types'
import {
  SECURITY_PROBLEMS,
  currentSession,
  hasOpenConfirmationWindow,
  strongReauthFailure,
  verifyStrongReauth,
  type StrongReauthResult,
} from './strong-reauth'

const NOW = 1_700_000_000
const USER = { id: 'user-1', email: 'ada@example.com', name: 'Ada', surname: 'Lovelace', passwordHash: 'hash' } as UserRecord
const SESSION = { id: 'sess-1', userId: USER.id, tokenHash: 'token-hash', confirmedUntil: null } as RefreshTokenRecord

type Variables = AppEnv['Variables']

describe('strong re-auth', () => {
  let recorded: ActivityLogEntry[]
  let passwordMatches: boolean
  let status: MfaStatus
  let getStatus: ReturnType<typeof vi.fn>
  let verifyCode: ReturnType<typeof vi.fn>
  let findActiveById: ReturnType<typeof vi.fn>
  let jwtPayload: Variables['jwtPayload']
  let verifyPassword: ReturnType<typeof vi.fn>
  let reserveAttempt: ReturnType<typeof vi.fn>
  let clearAttempts: ReturnType<typeof vi.fn>

  beforeEach(() => {
    recorded = []
    passwordMatches = true
    status = 'none'
    getStatus = vi.fn(async () => status)
    verifyCode = vi.fn(async (): Promise<MfaVerifyResult> => 'ok')
    findActiveById = vi.fn(async () => SESSION)
    jwtPayload = { sub: USER.id, sid: SESSION.id }
    verifyPassword = vi.fn(async () => passwordMatches)
    reserveAttempt = vi.fn(async (): Promise<PasswordAttemptDecision> => ({ allowed: true }))
    clearAttempts = vi.fn(async () => {})
  })

  /** Runs `action` inside a request carrying the stubbed collaborators. */
  async function inRequest<T>(action: (context: Parameters<typeof currentSession>[0]) => Promise<T> | T): Promise<{ response: Response; value: T }> {
    const limiter = { checkLimit: async () => ({ isAllowed: true }) }
    let value!: T
    const app = new Hono<AppEnv>()
    app.use('*', async (context, next) => {
      context.set('hashProvider', { verify: verifyPassword } as unknown as Variables['hashProvider'])
      context.set('mfaService', { getStatus, verifyCode } as unknown as Variables['mfaService'])
      context.set('passwordAttemptGuard', { reserve: reserveAttempt, clear: clearAttempts } as unknown as Variables['passwordAttemptGuard'])
      context.set('sessionRepository', { findActiveById } as unknown as Variables['sessionRepository'])
      context.set('rateLimiters', { getLimiter: () => limiter } as unknown as Variables['rateLimiters'])
      context.set('clock', { nowSeconds: () => NOW } as unknown as Variables['clock'])
      context.set('jwtPayload', jwtPayload)
      context.set('activityLogger', { log: async (entry: ActivityLogEntry) => { recorded.push(entry) } } as unknown as Variables['activityLogger'])
      await next()
    })
    app.get('/', async (context) => {
      value = await action(context)
      return context.json({ ok: true })
    })
    const response = await app.request('/', { headers: { 'cf-connecting-ip': '203.0.113.9' } }, {})
    return { response, value }
  }

  describe('verifyStrongReauth', () => {
    it('a wrong password yields invalid and the MFA status is never read', async () => {
      passwordMatches = false

      const { response, value } = await inRequest((context) => verifyStrongReauth(context, USER, { password: 'wrong' }))

      expect(response.status).toBe(200)
      expect(value).toEqual({ outcome: 'invalid' })
      expect(getStatus).not.toHaveBeenCalled()
    })

    it.each<MfaStatus>(['none', 'pending'])('a correct password with status %s yields ok and no code is verified', async (current) => {
      status = current

      const { response, value } = await inRequest((context) => verifyStrongReauth(context, USER, { password: 'right' }))

      expect(response.status).toBe(200)
      expect(value).toEqual({ outcome: 'ok', mfaStatus: current })
      expect(verifyCode).not.toHaveBeenCalled()
    })

    it('an active enrolment without a code yields code-required and no code is verified', async () => {
      status = 'active'

      const { response, value } = await inRequest((context) => verifyStrongReauth(context, USER, { password: 'right' }))

      expect(response.status).toBe(200)
      expect(value).toEqual({ outcome: 'code-required' })
      expect(verifyCode).not.toHaveBeenCalled()
    })

    it('an active enrolment with a correct code yields ok with status active', async () => {
      status = 'active'

      const { response, value } = await inRequest((context) => verifyStrongReauth(context, USER, { password: 'right', code: '123456' }))

      expect(response.status).toBe(200)
      expect(value).toEqual({ outcome: 'ok', mfaStatus: 'active' })
      expect(verifyCode).toHaveBeenCalledWith(USER.id, '123456')
    })

    it.each([
      ['an invalid code', () => 'invalid' as MfaVerifyResult, { outcome: 'invalid' }],
      ['a locked window', () => 'locked' as MfaVerifyResult, { outcome: 'rate-limited', retryAfterSeconds: MFA_VERIFY_ATTEMPT_LIMIT.windowSeconds }],
      ['a missing key', () => { throw new MfaNotConfiguredError() }, { outcome: 'unavailable' }],
    ])('%s maps to the matching outcome', async (_label, answer, expected) => {
      status = 'active'
      verifyCode.mockImplementation(async () => answer())
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

      const { response, value } = await inRequest((context) => verifyStrongReauth(context, USER, { password: 'right', code: '123456' }))

      expect(response.status).toBe(200)
      expect(value).toEqual(expected)
      consoleError.mockRestore()
    })

    it('a full password attempt window yields rate-limited and the password is never compared', async () => {
      reserveAttempt.mockResolvedValue({ allowed: false, retryAfterSeconds: 321, isFirstRefusal: false })

      const { response, value } = await inRequest((context) => verifyStrongReauth(context, USER, { password: 'right' }))

      expect(response.status).toBe(200)
      expect(value).toEqual({ outcome: 'rate-limited', retryAfterSeconds: 321 })
      expect(reserveAttempt).toHaveBeenCalledWith(USER.email)
      expect(verifyPassword).not.toHaveBeenCalled()
    })

    it('a correct password clears the password attempt window of the user', async () => {
      const { value } = await inRequest((context) => verifyStrongReauth(context, USER, { password: 'right' }))

      expect(value).toEqual({ outcome: 'ok', mfaStatus: 'none' })
      expect(clearAttempts).toHaveBeenCalledWith(USER.email)
    })

    it('a wrong password leaves the password attempt window as it is', async () => {
      passwordMatches = false

      const { value } = await inRequest((context) => verifyStrongReauth(context, USER, { password: 'wrong' }))

      expect(value).toEqual({ outcome: 'invalid' })
      expect(clearAttempts).not.toHaveBeenCalled()
    })
  })

  describe('currentSession', () => {
    it('returns null without reading the repository when sid is absent', async () => {
      jwtPayload = { sub: USER.id }

      const { response, value } = await inRequest((context) => currentSession(context))

      expect(response.status).toBe(200)
      expect(value).toBeNull()
      expect(findActiveById).not.toHaveBeenCalled()
    })

    it('looks the session up with sid, sub and now when sid is present', async () => {
      const { response, value } = await inRequest((context) => currentSession(context))

      expect(response.status).toBe(200)
      expect(value).toBe(SESSION)
      expect(findActiveById).toHaveBeenCalledWith(SESSION.id, USER.id, NOW)
    })
  })

  describe('hasOpenConfirmationWindow', () => {
    it.each([
      ['one second before the end', { ...SESSION, confirmedUntil: NOW + 1 }, true],
      ['at the end', { ...SESSION, confirmedUntil: NOW }, false],
      ['without a window', SESSION, false],
      ['without a session', null, false],
    ])('is %s → %s', (_label, session, expected) => {
      expect(hasOpenConfirmationWindow(session as RefreshTokenRecord | null, NOW)).toBe(expected)
    })
  })

  describe('strongReauthFailure', () => {
    it.each<[Exclude<StrongReauthResult, { outcome: 'ok' }>, keyof typeof SECURITY_PROBLEMS]>([
      [{ outcome: 'invalid' }, 'invalidCredentials'],
      [{ outcome: 'code-required' }, 'codeRequired'],
      [{ outcome: 'rate-limited', retryAfterSeconds: 42 }, 'rateLimited'],
      [{ outcome: 'unavailable' }, 'unavailable'],
    ])('answers %o with its problem', async (result, problemKey) => {
      let answer!: Response
      await inRequest((context) => { answer = strongReauthFailure(context, result) })

      expect(answer.status).toBe(SECURITY_PROBLEMS[problemKey].status)
      expect(await answer.json<{ type: string }>()).toMatchObject({ type: SECURITY_PROBLEMS[problemKey].type })
      expect(answer.headers.get('Retry-After')).toBe(result.outcome === 'rate-limited' ? '42' : null)
    })
  })
})
