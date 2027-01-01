// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import { MFA_VERIFY_ATTEMPT_LIMIT, MfaCiphertextError, MfaNotConfiguredError, type ActivityActor } from '@beechcms/core'
import type { AppEnv } from '../../../types'
import { checkDualKeyRateLimit } from '../../utils/dual-key-rate-limiter'
import { getClientIp } from '../../utils/request-utils'
import { emitSecurityEvent, type MfaVerifyFlow } from '../security-events/emit-security-event'

export type SecondFactorResult =
  | { outcome: 'ok' }
  | { outcome: 'invalid' }
  | { outcome: 'rate-limited'; retryAfterSeconds: number }
  | { outcome: 'unavailable' }

/**
 * Verifies a second-factor code for `actor` under the MFA token-bucket limiters and the durable
 * per-account attempt window, and records a failed code and a window that just filled up as security events.
 * Shared by the login and password-reset slices so both enforce identical semantics.
 */
export async function verifySecondFactor(
  context: Context<AppEnv>,
  actor: ActivityActor,
  code: string,
  flow: MfaVerifyFlow,
): Promise<SecondFactorResult> {
  const limiters = context.get('rateLimiters')
  const limit = await checkDualKeyRateLimit({
    ipLimiter: limiters.getLimiter('mfaVerify'),
    accountLimiter: limiters.getLimiter('mfaVerifyAccount'),
    clientIp: getClientIp(context.req),
    accountKey: actor.id,
  })
  if (!limit.isAllowed) return { outcome: 'rate-limited', retryAfterSeconds: limit.retryAfterSeconds ?? 1 }

  try {
    const result = await context.get('mfaService').verifyCode(actor.id, code)
    switch (result) {
      case 'ok':
        return { outcome: 'ok' }
      case 'invalid':
        emitSecurityEvent(context, { type: 'mfa_verify_failed', actor, flow })
        return { outcome: 'invalid' }
      case 'not-active':
        return { outcome: 'invalid' }
      case 'newly-locked':
        emitSecurityEvent(context, { type: 'mfa_locked', actor, flow })
        return { outcome: 'rate-limited', retryAfterSeconds: MFA_VERIFY_ATTEMPT_LIMIT.windowSeconds }
      case 'locked':
        // Upper bound: the window start is not exposed, and over-stating the wait is safe.
        return { outcome: 'rate-limited', retryAfterSeconds: MFA_VERIFY_ATTEMPT_LIMIT.windowSeconds }
    }
  } catch (error) {
    if (error instanceof MfaNotConfiguredError || error instanceof MfaCiphertextError) {
      if (context.env.ENV !== 'production') console.error('Second factor unavailable:', error.name)
      return { outcome: 'unavailable' }
    }
    throw error
  }
}
