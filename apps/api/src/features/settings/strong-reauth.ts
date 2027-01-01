// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import type { ActivityActor, MfaStatus, RefreshTokenRecord, UserRecord } from '@beechcms/core'
import type { AppEnv } from '../../types'
import { checkDualKeyRateLimit } from '../../shared/utils/dual-key-rate-limiter'
import { getClientIp } from '../../shared/utils/request-utils'
import { emitSecurityEvent } from '../../shared/services/security-events/emit-security-event'
import { verifySecondFactor } from '../../shared/services/second-factor/verify-second-factor'

/** Fixed length of the confirmation window (brief §4); never extended by use. */
export const CONFIRMATION_WINDOW_SECONDS = 300

export interface StrongReauthCredentials {
  password: string
  /** Required only when the user's enrolment is active. */
  code?: string
}

export type StrongReauthResult =
  | { outcome: 'ok'; mfaStatus: MfaStatus }
  | { outcome: 'invalid' }
  | { outcome: 'code-required' }
  | { outcome: 'rate-limited'; retryAfterSeconds: number }
  | { outcome: 'unavailable' }

/** Problem bodies of the account-security routes. The `type` keys are the dashboard's contract. */
export const SECURITY_PROBLEMS = {
  invalidCredentials: { type: 'invalid-credentials', title: 'Forbidden', status: 403, detail: 'Invalid credentials' },
  codeRequired: { type: 'mfa-code-required', title: 'Forbidden', status: 403, detail: 'A two-factor code is required' },
  reauthRequired: { type: 'reauth-required', title: 'Forbidden', status: 403, detail: 'Confirm your credentials to continue' },
  sessionRequired: { type: 'session-required', title: 'Forbidden', status: 403, detail: 'This operation needs an active dashboard session' },
  rateLimited: { type: 'rate-limited', title: 'Too Many Requests', status: 429, detail: 'Too many attempts, try again later' },
  unavailable: { type: 'mfa-unavailable', title: 'Service Unavailable', status: 503, detail: 'Two-factor authentication is not available' },
  notConfigured: {
    type: 'mfa-not-configured',
    title: 'Service Unavailable',
    status: 503,
    detail: 'Two-factor authentication needs MFA_ENCRYPTION_KEY on the API: run `npx beech init` locally, or `wrangler secret put MFA_ENCRYPTION_KEY` in production',
  },
  alreadyActive: { type: 'mfa-already-active', title: 'Conflict', status: 409, detail: 'Two-factor authentication is already active' },
  noPending: { type: 'mfa-no-pending-enrolment', title: 'Conflict', status: 409, detail: 'There is no enrolment to confirm' },
  notEnrolled: { type: 'mfa-not-enrolled', title: 'Not Found', status: 404, detail: 'Two-factor authentication is not set up' },
  emailNotConfigured: {
    type: 'email-not-configured',
    title: 'Service Unavailable',
    status: 503,
    detail: 'Changing the email needs a mail provider on the API: set EMAIL_API_KEY, or EMAIL_PROVIDER=smtp with SMTP_HOST',
  },
  emailUnchanged: { type: 'email-unchanged', title: 'Bad Request', status: 400, detail: 'This is already the email of the account' },
  emailChangeInvalid: { type: 'email-change-invalid', title: 'Bad Request', status: 400, detail: 'The link is invalid, expired or already used' },
  invalidCode: { type: 'mfa-invalid-code', title: 'Bad Request', status: 400, detail: 'Invalid two-factor code' },
} as const

/** The user as an activity actor. */
export function actorOf(user: UserRecord): ActivityActor {
  return { id: user.id, email: user.email, name: [user.name, user.surname].filter(Boolean).join(' ') || null }
}

/** The caller's active dashboard session (the `sid` claim), or null for a token without one or a revoked/expired session. */
export async function currentSession(context: Context<AppEnv>): Promise<RefreshTokenRecord | null> {
  const { sid, sub } = context.get('jwtPayload')
  if (typeof sid !== 'string' || sid === '') return null
  return context.get('sessionRepository').findActiveById(sid, sub, context.get('clock').nowSeconds())
}

/** True while `session.confirmedUntil` is in the future. Only a new strong re-auth moves it. */
export function hasOpenConfirmationWindow(session: RefreshTokenRecord | null, nowSeconds: number): boolean {
  return session !== null && session.confirmedUntil !== null && session.confirmedUntil > nowSeconds
}

/**
 * Brief rule 4: the password, plus a fresh TOTP code when MFA is active. Never opens the window itself.
 * Every password check spends a token first (per IP and per user id) and an attempt of the durable per-account
 * window, as the login does: a stolen access token must not turn these routes into an unthrottled password oracle.
 */
export async function verifyStrongReauth(
  context: Context<AppEnv>,
  user: UserRecord,
  credentials: StrongReauthCredentials,
): Promise<StrongReauthResult> {
  const limiters = context.get('rateLimiters')
  const limit = await checkDualKeyRateLimit({
    ipLimiter: limiters.getLimiter('reauth'),
    accountLimiter: limiters.getLimiter('reauthAccount'),
    clientIp: getClientIp(context.req),
    accountKey: user.id,
  })
  if (!limit.isAllowed) return { outcome: 'rate-limited', retryAfterSeconds: limit.retryAfterSeconds ?? 1 }

  // Keyed on the email, so sign-in and re-checks share one window: a stolen access token gets no guesses of its own.
  const passwordGuard = context.get('passwordAttemptGuard')
  const attempt = await passwordGuard.reserve(user.email)
  if (!attempt.allowed) {
    if (attempt.isFirstRefusal) emitSecurityEvent(context, { type: 'password_locked', actor: actorOf(user), flow: 'reauth' })
    return { outcome: 'rate-limited', retryAfterSeconds: attempt.retryAfterSeconds }
  }

  const passwordMatches = await context.get('hashProvider').verify(credentials.password, user.passwordHash)
  if (!passwordMatches) return { outcome: 'invalid' }
  await passwordGuard.clear(user.email)

  const mfaStatus = await context.get('mfaService').getStatus(user.id)
  if (mfaStatus !== 'active') return { outcome: 'ok', mfaStatus }
  if (credentials.code === undefined) return { outcome: 'code-required' }

  const second = await verifySecondFactor(context, actorOf(user), credentials.code, 'reauth')
  return second.outcome === 'ok' ? { outcome: 'ok', mfaStatus: 'active' } : second
}

/**
 * The HTTP answer for a refused strong re-auth; the same for every caller.
 * The return type stays inferred: an explicit `Response` erases the typed route output the RPC client reads.
 */
export function strongReauthFailure(context: Context<AppEnv>, result: Exclude<StrongReauthResult, { outcome: 'ok' }>) {
  switch (result.outcome) {
    case 'invalid':
      return context.json(SECURITY_PROBLEMS.invalidCredentials, 403)
    case 'code-required':
      return context.json(SECURITY_PROBLEMS.codeRequired, 403)
    case 'rate-limited':
      return context.json(SECURITY_PROBLEMS.rateLimited, 429, { 'Retry-After': String(result.retryAfterSeconds) })
    case 'unavailable':
      return context.json(SECURITY_PROBLEMS.unavailable, 503)
  }
}
