// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * @module @beechcms/api/auth
 * @description Authentication router sub-application providing login, refresh, and logout endpoints.
 */

/// <reference types="@cloudflare/workers-types" />
import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { loginRequestSchema, mfaVerifyRequestSchema, sha256hex, type ActivityActor, type UserRecord } from '@beechcms/core'
import type { Env, Variables } from '../types'
import { AUTH_ERRORS } from './constants'
import { verifyPassword, DUMMY_PASSWORD_HASH } from './utils/login-helpers'
import { generateOpaqueToken } from '../shared/utils/opaque-token'
import { getClientIp } from '../shared/utils/request-utils'
import { checkDualKeyRateLimit, normalizeAccountKey } from '../shared/utils/dual-key-rate-limiter'
import { zodJson, type ZodJsonInput } from '../shared/utils/zod-json'
import { logActivity, requestOrigin } from '../shared/services/activity-log/log-activity'
import { emitSecurityEvent } from '../shared/services/security-events/emit-security-event'
import { runInBackground } from '../shared/utils/run-in-background'
import { verifySecondFactor } from '../shared/services/second-factor/verify-second-factor'
import { JoseLoginChallengeService } from './providers/login-challenge'

/** Refresh token expiration duration in days (7 days). */
const REFRESH_TOKEN_EXPIRY_DAYS = 7

/** Number of seconds in a 24-hour day. */
const SECONDS_PER_DAY = 24 * 60 * 60

/** Path scope for auth refresh cookies. */
const AUTH_COOKIE_PATH = '/auth'

/** Environment of the authentication sub-application. */
type AuthEnv = { Bindings: Env; Variables: Variables }

/** Context type specialized for the authentication sub-application. */
type AuthContext = Context<AuthEnv>

/**
 * Determines whether the incoming request URL was transmitted over HTTPS.
 *
 * @param url - Absolute URL of the incoming request.
 * @returns `true` if the protocol is HTTPS; otherwise `false`.
 */
function isRequestSecure(url: string): boolean {
  return new URL(url).protocol === 'https:'
}

/**
 * Constructs cookie options for setting the persistent refresh token.
 *
 * @param secure - Whether the cookie requires HTTPS transport.
 * @returns Options object compatible with `hono/cookie` `setCookie`.
 */
function getRefreshTokenCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: 'Strict' as const,
    maxAge: REFRESH_TOKEN_EXPIRY_DAYS * SECONDS_PER_DAY,
    path: AUTH_COOKIE_PATH,
  }
}

/**
 * Constructs cookie options for deleting the refresh token cookie.
 *
 * @param secure - Whether the cookie requires HTTPS transport.
 * @returns Options object compatible with `hono/cookie` `deleteCookie`.
 */
function getRefreshTokenDeleteCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: 'Strict' as const,
    path: AUTH_COOKIE_PATH,
  }
}

/**
 * Builds a standardized 429 Too Many Requests response with optional Retry-After header.
 *
 * @param context - Hono request context.
 * @param retryAfterSeconds - Optional seconds to wait before retrying.
 * @returns Standard HTTP 429 response.
 */
function createRateLimitResponse(context: AuthContext, retryAfterSeconds?: number) {
  const headers: Record<string, string> = {}
  if (retryAfterSeconds !== undefined) {
    headers['Retry-After'] = String(retryAfterSeconds)
  }
  return context.json({ error: AUTH_ERRORS.RATE_LIMIT_EXCEEDED }, 429, headers)
}

/**
 * Handles unexpected authentication errors and returns a generic 500 error response.
 * In non-production environments, logs the error details for diagnostics.
 *
 * @param context - Hono request context.
 * @param error - The caught error instance or rejection reason.
 * @param operationName - Human-readable operation name for diagnostic logging.
 * @returns Standard HTTP 500 response.
 */
function handleAuthError(context: AuthContext, error: unknown, operationName: string) {
  if (context.env.ENV !== 'production') {
    console.error(`${operationName} error:`, error)
  }
  return context.json({ error: AUTH_ERRORS.GENERIC_ERROR }, 500)
}

/**
 * Malformed or out-of-bounds login input. It still counts against the IP limiter, so a client
 * cannot probe the validator for free.
 */
async function rejectInvalidLogin(context: AuthContext) {
  const ipLimit = await context.get('rateLimiters').getLimiter('login').checkLimit(getClientIp(context.req))
  if (!ipLimit.isAllowed) return createRateLimitResponse(context, ipLimit.retryAfterSeconds)
  return context.json({ error: AUTH_ERRORS.INVALID_REQUEST }, 400)
}

/** Malformed second-step input. It still counts against the MFA IP limiter. */
async function rejectInvalidMfaVerify(context: AuthContext) {
  const ipLimit = await context.get('rateLimiters').getLimiter('mfaVerify').checkLimit(getClientIp(context.req))
  if (!ipLimit.isAllowed) return createRateLimitResponse(context, ipLimit.retryAfterSeconds)
  return context.json({ error: AUTH_ERRORS.INVALID_REQUEST }, 400)
}

/** The user as an activity actor. */
function actorOf(user: UserRecord): ActivityActor {
  return { id: user.id, email: user.email, name: [user.name, user.surname].filter(Boolean).join(' ') || null }
}

/**
 * Opens a session for an authenticated user: access JWT, hashed refresh token row, refresh cookie and the
 * `login` activity entry carrying `loginDetails`.
 */
async function startSession(context: AuthContext, user: UserRecord, loginDetails: Record<string, unknown>) {
  const sessionId = context.get('idGenerator').uuid()
  const accessToken = await context.get('tokenService').issue({
    sub: user.id,
    email: user.email,
    name: user.name ?? undefined,
    surname: user.surname ?? undefined,
    sid: sessionId,
  })
  const refreshToken = generateOpaqueToken()
  const refreshTokenHash = await sha256hex(refreshToken)
  const nowSeconds = context.get('clock').nowSeconds()

  await context.get('sessionRepository').saveRefreshToken({
    id: sessionId,
    userId: user.id,
    tokenHash: refreshTokenHash,
    expiresAt: nowSeconds + REFRESH_TOKEN_EXPIRY_DAYS * SECONDS_PER_DAY,
  })

  setCookie(context, 'refresh_token', refreshToken, getRefreshTokenCookieOptions(isRequestSecure(context.req.url)))
  logActivity(context, {
    action: 'login', entityType: 'auth', entityId: user.id,
    details: loginDetails,
    actor: actorOf(user),
  })
  return context.json({ token: accessToken, expiresIn: '15m' }, 200)
}

/**
 * Tells the owner of `email`, if there is one, that the password window just filled up. The lookup runs after the
 * response and for any address, so the 429 never tells a known account from an unknown one.
 */
function reportPasswordLockout(context: AuthContext, email: string): void {
  runInBackground(context, async () => {
    try {
      const user = await context.get('userRepository').findByEmail(normalizeAccountKey(email))
      if (user) emitSecurityEvent(context, { type: 'password_locked', actor: actorOf(user), flow: 'login' })
    } catch (error) {
      console.error('Login: could not report a full password window', error)
    }
  })
}

/**
 * POST /auth/login
 *
 * Authenticates user credentials via dual-key rate limiting, the durable per-account password attempt window,
 * constant-time password hash comparison, and issues a short-lived access JWT token plus a rotated HTTP-only
 * refresh cookie.
 */
async function loginHandler(context: Context<AuthEnv, string, ZodJsonInput<typeof loginRequestSchema>>) {
  try {
    const clientIp = getClientIp(context.req)
    const { email, password } = context.req.valid('json')

    // Dual-Key Rate Limit Check (pre-database, pre-crypto)
    const dualKeyResult = await checkDualKeyRateLimit({
      ipLimiter: context.get('rateLimiters').getLimiter('login'),
      accountLimiter: context.get('rateLimiters').getLimiter('loginAccount'),
      clientIp,
      accountKey: email,
    })

    if (!dualKeyResult.isAllowed) {
      return createRateLimitResponse(context, dualKeyResult.retryAfterSeconds)
    }

    // The buckets above live in one isolate; this window is the bound every isolate shares. Spent before the
    // user lookup and for any address, so known and unknown accounts cost the same and get the same 429.
    const passwordAttempt = await context.get('passwordAttemptGuard').reserve(email)
    if (!passwordAttempt.allowed) {
      if (passwordAttempt.isFirstRefusal) reportPasswordLockout(context, email)
      return createRateLimitResponse(context, passwordAttempt.retryAfterSeconds)
    }

    const normalizedEmail = normalizeAccountKey(email)
    const user = await context.get('userRepository').findByEmail(normalizedEmail)
    const hashToCompare = user?.passwordHash ?? DUMMY_PASSWORD_HASH
    const isValid = await verifyPassword(password, hashToCompare, context.get('hashProvider'))

    if (!user || !isValid || !user.isActive) {
      // Only a real account has a history to add to: a made-up address would just be noise in nobody's log.
      if (user) {
        logActivity(context, {
          action: 'login_failed', entityType: 'auth', entityId: user.id,
          details: { ...requestOrigin(context), reason: isValid ? 'inactive' : 'wrong-password' },
          actor: actorOf(user),
        })
      }
      return context.json({ error: AUTH_ERRORS.INVALID_CREDENTIALS }, 401)
    }

    await context.get('passwordAttemptGuard').clear(normalizedEmail)

    // Read only after the password matched, so a wrong password costs the same for every account.
    if ((await context.get('mfaService').getStatus(user.id)) === 'active') {
      const challenge = await new JoseLoginChallengeService(context.env.JWT_SECRET, context.get('clock')).issue(user.id)
      return context.json({ mfaRequired: true as const, challenge, expiresIn: '5m' }, 200)
    }

    return await startSession(context, user, requestOrigin(context))
  } catch (error) {
    return handleAuthError(context, error, 'Login')
  }
}

/**
 * POST /auth/mfa/verify
 *
 * Second step of a sign-in with an active second factor: a valid challenge plus a fresh TOTP code opens the
 * session. Every refusal answers the same generic 401, so the response never names the failing element.
 */
async function mfaVerifyHandler(context: Context<AuthEnv, string, ZodJsonInput<typeof mfaVerifyRequestSchema>>) {
  try {
    const { challenge, code } = context.req.valid('json')

    const refuseCredentials = async () => {
      const ipLimit = await context.get('rateLimiters').getLimiter('mfaVerify').checkLimit(getClientIp(context.req))
      if (!ipLimit.isAllowed) return createRateLimitResponse(context, ipLimit.retryAfterSeconds)
      return context.json({ error: AUTH_ERRORS.INVALID_CREDENTIALS }, 401)
    }

    const userId = await new JoseLoginChallengeService(context.env.JWT_SECRET, context.get('clock')).verify(challenge)
    if (!userId) return refuseCredentials()

    const user = await context.get('userRepository').findById(userId)
    if (!user || !user.isActive) return refuseCredentials()

    const result = await verifySecondFactor(context, actorOf(user), code, 'login')
    switch (result.outcome) {
      case 'ok':
        return await startSession(context, user, { ...requestOrigin(context), mfa: true })
      case 'rate-limited':
        return createRateLimitResponse(context, result.retryAfterSeconds)
      case 'unavailable':
        return context.json({ error: AUTH_ERRORS.MFA_UNAVAILABLE, code: 'mfa_unavailable' }, 503)
      case 'invalid':
        return context.json({ error: AUTH_ERRORS.INVALID_CREDENTIALS }, 401)
    }
  } catch (error) {
    return handleAuthError(context, error, 'MFA verify')
  }
}

/**
 * POST /auth/refresh
 *
 * Rotates an existing refresh token session, issuing a new JWT access token and replacing
 * the refresh token cookie with automatic single-use rotation and atomic revocation rollback.
 */
async function refreshHandler(context: AuthContext) {
  try {
    const clientIp = getClientIp(context.req)
    const refreshRateLimit = await context.get('rateLimiters').getLimiter('tokenRefresh').checkLimit(clientIp)
    if (!refreshRateLimit.isAllowed) {
      return createRateLimitResponse(context, refreshRateLimit.retryAfterSeconds)
    }

    const refreshToken = getCookie(context, 'refresh_token')
    if (!refreshToken) return context.json({ error: 'Refresh token missing' }, 401)

    const nowSeconds = context.get('clock').nowSeconds()
    const tokenHash = await sha256hex(refreshToken)
    const activeSession = await context.get('sessionRepository').findActiveByHash(tokenHash, nowSeconds)
    if (!activeSession) return context.json({ error: 'Invalid refresh token' }, 401)

    const user = await context.get('userRepository').findById(activeSession.userId)
    if (!user) {
      await context.get('sessionRepository').revokeByHash(tokenHash, nowSeconds)
      return context.json({ error: 'User not found' }, 401)
    }
    if (!user.isActive) {
      await context.get('sessionRepository').revokeByHash(tokenHash, nowSeconds)
      return context.json({ error: 'Invalid refresh token' }, 401)
    }

    // Issue new tokens before revoking the old one to avoid lockout on persistence failure
    const newSessionId = context.get('idGenerator').uuid()
    const newAccessToken = await context.get('tokenService').issue({
      sub: user.id,
      email: user.email,
      name: user.name ?? undefined,
      surname: user.surname ?? undefined,
      sid: newSessionId,
    })
    const newRefreshToken = generateOpaqueToken()
    const newRefreshTokenHash = await sha256hex(newRefreshToken)

    await context.get('sessionRepository').saveRefreshToken({
      id: newSessionId,
      userId: user.id,
      tokenHash: newRefreshTokenHash,
      expiresAt: nowSeconds + REFRESH_TOKEN_EXPIRY_DAYS * SECONDS_PER_DAY,
      confirmedUntil: activeSession.confirmedUntil,
    })

    try {
      const revoked = await context.get('sessionRepository').revokeByHash(tokenHash, nowSeconds)
      if (!revoked) {
        await context.get('sessionRepository').revokeByHash(newRefreshTokenHash, nowSeconds)
        return context.json({ error: 'Invalid refresh token' }, 401)
      }

      setCookie(context, 'refresh_token', newRefreshToken, getRefreshTokenCookieOptions(isRequestSecure(context.req.url)))
      return context.json({ token: newAccessToken, expiresIn: '15m' }, 200)
    } catch (error) {
      await context.get('sessionRepository').revokeByHash(newRefreshTokenHash, nowSeconds).catch(() => {})
      throw error
    }
  } catch (error) {
    return handleAuthError(context, error, 'Refresh')
  }
}

/**
 * POST /auth/logout
 *
 * Revokes the active session associated with the provided refresh token cookie and clears the cookie.
 */
async function logoutHandler(context: AuthContext) {
  try {
    const refreshToken = getCookie(context, 'refresh_token')
    if (refreshToken) {
      const nowSeconds = context.get('clock').nowSeconds()
      const tokenHash = await sha256hex(refreshToken)
      const activeSession = await context.get('sessionRepository').findActiveByHash(tokenHash, nowSeconds)
      await context.get('sessionRepository').revokeByHash(tokenHash, nowSeconds)
      const signedOutUser = activeSession ? await context.get('userRepository').findById(activeSession.userId) : null
      if (signedOutUser) {
        logActivity(context, {
          action: 'logout', entityType: 'auth', entityId: signedOutUser.id,
          details: requestOrigin(context),
          actor: actorOf(signedOutUser),
        })
      }
    }
    deleteCookie(context, 'refresh_token', getRefreshTokenDeleteCookieOptions(isRequestSecure(context.req.url)))
    return context.json({ message: 'Logged out' }, 200)
  } catch (error) {
    return handleAuthError(context, error, 'Logout')
  }
}

/**
 * Hono router for all authentication endpoints (`/auth/login`, `/auth/mfa/verify`, `/auth/refresh`, `/auth/logout`).
 * Registered as one chain so the route types reach `AppType` (see `../routes.ts`).
 */
export const authApp = new Hono<{ Bindings: Env; Variables: Variables }>()
  .post('/auth/login', zodJson(loginRequestSchema, rejectInvalidLogin), loginHandler)
  .post('/auth/mfa/verify', zodJson(mfaVerifyRequestSchema, rejectInvalidMfaVerify), mfaVerifyHandler)
  .post('/auth/refresh', refreshHandler)
  .post('/auth/logout', logoutHandler)
