// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import {
  MfaCiphertextError,
  MfaNotConfiguredError,
  type ActivityLogEntry,
  type MfaConfirmResult,
  type MfaStatus,
  type RefreshTokenRecord,
} from '@beechcms/core'
import type { AppEnv } from '../../types'
import { buildDefaultRegistry } from '../../middleware/rate-limit.middleware'
import { settingsSecurityApp } from './security.router'
import { CONFIRMATION_WINDOW_SECONDS } from './strong-reauth'

const NOW = 1_700_000_000
const USER = { id: 'user-1', email: 'ada@example.com', name: 'Ada', surname: 'Lovelace', passwordHash: 'hash' }
const OPEN_WINDOW_SESSION = { id: 'sess-1', userId: USER.id, tokenHash: 'token-hash', confirmedUntil: NOW + 60 } as RefreshTokenRecord
const CLOSED_WINDOW_SESSION = { ...OPEN_WINDOW_SESSION, confirmedUntil: null } as RefreshTokenRecord
const PASSWORD_AND_CODE = { password: 'right', code: '123456' }

type Variables = AppEnv['Variables']

describe('settingsSecurityApp', () => {
  let recorded: ActivityLogEntry[]
  let user: typeof USER | null
  let session: RefreshTokenRecord | null
  let passwordMatches: boolean
  let status: MfaStatus
  let verify: ReturnType<typeof vi.fn>
  let getStatus: ReturnType<typeof vi.fn>
  let verifyCode: ReturnType<typeof vi.fn>
  let startEnrolment: ReturnType<typeof vi.fn>
  let confirmEnrolment: ReturnType<typeof vi.fn>
  let disable: ReturnType<typeof vi.fn>
  let openConfirmationWindow: ReturnType<typeof vi.fn>
  let findActiveById: ReturnType<typeof vi.fn>

  beforeEach(() => {
    recorded = []
    user = USER
    session = CLOSED_WINDOW_SESSION
    passwordMatches = true
    status = 'none'
    verify = vi.fn(async () => passwordMatches)
    getStatus = vi.fn(async () => status)
    verifyCode = vi.fn(async () => 'ok')
    startEnrolment = vi.fn(async () => ({ secret: 'JBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/Beech:ada?secret=JBSWY3DPEHPK3PXP' }))
    confirmEnrolment = vi.fn(async (): Promise<MfaConfirmResult> => 'activated')
    disable = vi.fn(async () => true)
    openConfirmationWindow = vi.fn(async () => true)
    findActiveById = vi.fn(async () => session)
  })

  function buildApp(
    jwtPayload: Variables['jwtPayload'] = { sub: USER.id, sid: OPEN_WINDOW_SESSION.id },
    rateLimiters: Variables['rateLimiters'] = { getLimiter: () => ({ checkLimit: async () => ({ isAllowed: true }) }) } as unknown as Variables['rateLimiters'],
  ) {
    const app = new Hono<AppEnv>()
    app.use('*', async (context, next) => {
      context.set('userRepository', { findById: async () => user } as unknown as Variables['userRepository'])
      context.set('hashProvider', { verify } as unknown as Variables['hashProvider'])
      context.set('mfaService', { getStatus, verifyCode, startEnrolment, confirmEnrolment, disable } as unknown as Variables['mfaService'])
      context.set('passwordAttemptGuard', { reserve: async () => ({ allowed: true }), clear: async () => {} } as unknown as Variables['passwordAttemptGuard'])
      context.set('sessionRepository', { findActiveById, openConfirmationWindow } as unknown as Variables['sessionRepository'])
      context.set('rateLimiters', rateLimiters)
      context.set('clock', { nowSeconds: () => NOW } as unknown as Variables['clock'])
      context.set('jwtPayload', jwtPayload)
      context.set('activityLogger', { log: async (entry: ActivityLogEntry) => { recorded.push(entry) } } as unknown as Variables['activityLogger'])
      await next()
    })
    app.route('/', settingsSecurityApp)
    return app
  }

  function post(app: ReturnType<typeof buildApp>, path: string, body?: unknown) {
    return app.request(
      path,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.9' }, body: JSON.stringify(body ?? {}) },
      {},
    )
  }

  describe('POST /reauth', () => {
    it('repeated wrong passwords are refused with 429 and the password stops being checked', async () => {
      passwordMatches = false
      const app = buildApp({ sub: USER.id, sid: OPEN_WINDOW_SESSION.id }, buildDefaultRegistry())

      const statuses: number[] = []
      for (let attempt = 0; attempt < 6; attempt++) statuses.push((await post(app, '/reauth', { password: `guess-${attempt}` })).status)
      const refused = await post(app, '/reauth', { password: 'right' })

      expect(statuses).toEqual([403, 403, 403, 403, 403, 429])
      expect(refused.status).toBe(429)
      expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0)
      expect(verify).toHaveBeenCalledTimes(5)
    })

    it('a token without a session answers 403 session-required and checks no password', async () => {
      const response = await post(buildApp({ sub: USER.id }), '/reauth', { password: 'right' })

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'session-required' })
      expect(verify).not.toHaveBeenCalled()
    })

    it('opens the window at now plus the window length and answers its length', async () => {
      const response = await post(buildApp(), '/reauth', { password: 'right' })

      expect(response.status).toBe(200)
      expect(await response.json<{ expiresIn: number }>()).toEqual({ expiresIn: CONFIRMATION_WINDOW_SECONDS })
      expect(openConfirmationWindow).toHaveBeenCalledWith(OPEN_WINDOW_SESSION.id, USER.id, NOW + 300, NOW)
    })

    it('answers 403 session-required when the session was revoked in between', async () => {
      openConfirmationWindow.mockResolvedValue(false)

      const response = await post(buildApp(), '/reauth', { password: 'right' })

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'session-required' })
    })

    it('a wrong password answers 403 invalid-credentials and opens no window', async () => {
      passwordMatches = false

      const response = await post(buildApp(), '/reauth', { password: 'wrong' })

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'invalid-credentials' })
      expect(openConfirmationWindow).not.toHaveBeenCalled()
    })
  })

  describe('GET /mfa', () => {
    it('answers the status of the caller', async () => {
      status = 'pending'

      const response = await buildApp().request('/mfa', {}, {})

      expect(response.status).toBe(200)
      expect(await response.json<{ status: MfaStatus }>()).toEqual({ status: 'pending' })
    })
  })

  describe('POST /mfa/enrolment', () => {
    it('answers the secret with Cache-Control no-store', async () => {
      const response = await post(buildApp(), '/mfa/enrolment')

      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(await response.json<{ secret: string; otpauthUri: string }>()).toMatchObject({ secret: 'JBSWY3DPEHPK3PXP' })
      expect(startEnrolment).toHaveBeenCalledWith(USER.id, USER.email)
    })

    it('an active enrolment answers 409 mfa-already-active', async () => {
      startEnrolment.mockResolvedValue('already-active')

      const response = await post(buildApp(), '/mfa/enrolment')

      expect(response.status).toBe(409)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'mfa-already-active' })
    })

    it('a missing key answers 503 mfa-not-configured', async () => {
      startEnrolment.mockRejectedValue(new MfaNotConfiguredError())

      const response = await post(buildApp(), '/mfa/enrolment')

      expect(response.status).toBe(503)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'mfa-not-configured' })
    })
  })

  describe('POST /mfa/enrolment/confirm', () => {
    it('a closed window answers 403 reauth-required and confirms nothing', async () => {
      const response = await post(buildApp(), '/mfa/enrolment/confirm', { code: '123456' })

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'reauth-required' })
      expect(confirmEnrolment).not.toHaveBeenCalled()
    })

    it('an activated enrolment answers 200, keeps the session and records one mfa-enabled entry', async () => {
      session = OPEN_WINDOW_SESSION

      const response = await post(buildApp(), '/mfa/enrolment/confirm', { code: '123456' })

      expect(response.status).toBe(200)
      expect(await response.json<{ status: string }>()).toEqual({ status: 'active' })
      expect(confirmEnrolment).toHaveBeenCalledWith(USER.id, '123456', OPEN_WINDOW_SESSION.tokenHash)
      expect(recorded).toHaveLength(1)
      expect(recorded[0]).toMatchObject({ action: 'update', entityType: 'user', details: { op: 'mfa-enabled' } })
    })

    it.each([
      ['an invalid code', async (): Promise<MfaConfirmResult> => 'invalid-code', 400, 'mfa-invalid-code'],
      ['no pending enrolment', async (): Promise<MfaConfirmResult> => 'no-pending', 409, 'mfa-no-pending-enrolment'],
      ['an unreadable ciphertext', async (): Promise<MfaConfirmResult> => { throw new MfaCiphertextError() }, 503, 'mfa-unavailable'],
      ['a missing key', async (): Promise<MfaConfirmResult> => { throw new MfaNotConfiguredError() }, 503, 'mfa-not-configured'],
    ])('%s is refused with its problem and records nothing', async (_label, answer, expectedStatus, expectedType) => {
      session = OPEN_WINDOW_SESSION
      confirmEnrolment.mockImplementation(answer)

      const response = await post(buildApp(), '/mfa/enrolment/confirm', { code: '123456' })

      expect(response.status).toBe(expectedStatus)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: expectedType })
      expect(recorded).toEqual([])
    })
  })

  describe('POST /mfa/disable', () => {
    it('an active enrolment answers 200 and records one mfa-disabled entry', async () => {
      status = 'active'
      session = OPEN_WINDOW_SESSION

      const response = await post(buildApp(), '/mfa/disable', PASSWORD_AND_CODE)

      expect(response.status).toBe(200)
      expect(await response.json<{ status: string }>()).toEqual({ status: 'none' })
      expect(disable).toHaveBeenCalledWith(USER.id, OPEN_WINDOW_SESSION.tokenHash)
      expect(recorded).toHaveLength(1)
      expect(recorded[0]).toMatchObject({ details: { op: 'mfa-disabled' } })
    })

    it('a pending enrolment answers 200 with the password alone and records nothing', async () => {
      status = 'pending'

      const response = await post(buildApp(), '/mfa/disable', { password: 'right' })

      expect(response.status).toBe(200)
      expect(recorded).toEqual([])
    })

    it('answers 404 mfa-not-enrolled when there was nothing to remove', async () => {
      disable.mockResolvedValue(false)

      const response = await post(buildApp(), '/mfa/disable', { password: 'right' })

      expect(response.status).toBe(404)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'mfa-not-enrolled' })
    })

    it('an open window does not replace the code: answers 403 mfa-code-required and disables nothing', async () => {
      status = 'active'
      session = OPEN_WINDOW_SESSION

      const response = await post(buildApp(), '/mfa/disable', { password: 'right' })

      expect(response.status).toBe(403)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'mfa-code-required' })
      expect(disable).not.toHaveBeenCalled()
    })
  })

  describe('a missing user', () => {
    it.each([
      ['/reauth', { password: 'right' }],
      ['/mfa/enrolment', {}],
      ['/mfa/enrolment/confirm', { code: '123456' }],
      ['/mfa/disable', { password: 'right' }],
    ])('POST %s answers 404', async (path, body) => {
      user = null

      const response = await post(buildApp(), path, body)

      expect(response.status).toBe(404)
    })
  })
})
