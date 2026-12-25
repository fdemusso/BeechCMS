// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { logActivity, requestOrigin } from '../../shared/services/activity-log/log-activity'
import { emitSecurityEvent } from '../../shared/services/security-events/emit-security-event'
import { verifySecondFactor } from '../../shared/services/second-factor/verify-second-factor'
import type { Context } from 'hono'
import type { AppEnv } from '../../types'
import type { ZodJsonInput } from '../../shared/utils/zod-json'
import { sendPasswordChangedEmail, resolveEmailLocale } from '../../shared/email'
import { sha256hex } from '@beechcms/core'
import type { resetPasswordBodySchema } from './password-reset.schema'

const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_LENGTH = 128
/** bcrypt hasha solo i primi 72 byte UTF-8; oltre viene ignorato silenziosamente */
const MAX_PASSWORD_BYTES = 72

const MFA_REQUIRED_ERROR = { error: 'Two-factor code required', code: 'mfa_required' } as const
const MFA_INVALID_ERROR = { error: 'Invalid two-factor code', code: 'mfa_invalid' } as const
const MFA_UNAVAILABLE_ERROR = { error: 'Two-factor authentication is not available', code: 'mfa_unavailable' } as const

/**
 * Handles the actual password reset process using a valid token.
 */
export async function resetPassword(
  context: Context<AppEnv, string, ZodJsonInput<typeof resetPasswordBodySchema>>
) {
  const { env, executionCtx } = context

  const payload = context.req.valid('json')

  const resetToken = payload.token
  if (typeof resetToken !== 'string' || !resetToken) {
    return context.json({ error: 'Invalid or expired token' }, 400)
  }

  const newPassword = payload.password
  const isPasswordInvalid =
    typeof newPassword !== 'string' ||
    newPassword.length < MIN_PASSWORD_LENGTH ||
    newPassword.length > MAX_PASSWORD_LENGTH

  if (isPasswordInvalid) {
    return context.json({
      error: `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`,
    }, 400)
  }

  if (new TextEncoder().encode(newPassword as string).length > MAX_PASSWORD_BYTES) {
    return context.json({
      error: `Password must not exceed ${MAX_PASSWORD_BYTES} bytes when UTF-8 encoded`,
    }, 400)
  }

  const emailLocale = resolveEmailLocale(payload.locale)
  const tokenHash = await sha256hex(resetToken as string)
  const nowTimestamp = context.get('clock').nowSeconds()

  const tokenRecord = await context.get('passwordResetTokenRepository').findValidByHashWithEmail(tokenHash, nowTimestamp)
  if (!tokenRecord) {
    return context.json({ error: 'Invalid or expired token' }, 400)
  }

  // Judged before the hash, so a wrong code costs no bcrypt work and consumes no token.
  const hasActiveSecondFactor = (await context.get('mfaService').getStatus(tokenRecord.userId)) === 'active'
  if (hasActiveSecondFactor) {
    const { mfaCode } = payload
    if (typeof mfaCode !== 'string' || mfaCode === '') return context.json(MFA_REQUIRED_ERROR, 400)

    const second = await verifySecondFactor(context, { id: tokenRecord.userId, email: tokenRecord.email }, mfaCode, 'password-reset')
    switch (second.outcome) {
      case 'invalid':
        return context.json(MFA_INVALID_ERROR, 400)
      case 'rate-limited':
        return context.json({ error: 'Too many requests' }, 429, { 'Retry-After': String(second.retryAfterSeconds) })
      case 'unavailable':
        return context.json(MFA_UNAVAILABLE_ERROR, 503)
      case 'ok':
        break
    }
  }

  const hashedNewPassword = await context.get('hashProvider').hash(newPassword as string)

  // The validity read above is not a claim: only the atomic redeem decides the single winner.
  const isRedeemed = await context.get('passwordResetTokenRepository').redeem({
    tokenId: tokenRecord.id,
    userId: tokenRecord.userId,
    newPasswordHash: hashedNewPassword,
    nowTimestamp,
  })
  if (!isRedeemed) {
    return context.json({ error: 'Invalid or expired token' }, 400)
  }

  // The reset link proved control of the inbox: it is the way out of a window filled by someone else's guesses.
  await context.get('passwordAttemptGuard').clear(tokenRecord.email)

  const resetActor = { id: tokenRecord.userId, email: tokenRecord.email }
  if (hasActiveSecondFactor) {
    emitSecurityEvent(context, { type: 'password_reset_with_mfa', actor: resetActor })
  } else {
    logActivity(context, {
      action: 'update', entityType: 'user', entityId: tokenRecord.userId,
      details: { op: 'password-reset', sessionsRevoked: true, ...requestOrigin(context) },
      actor: resetActor,
    })
  }

  const smtpBaseUrl = env.SMTP_HOST
    ? `http://${env.SMTP_HOST}:${env.SMTP_PORT ?? '8025'}`
    : undefined
  const sendNotification = async () => {
    try {
      await sendPasswordChangedEmail({
        to: tokenRecord.email,
        locale: emailLocale,
        apiKey: env.RESEND_API_KEY ?? '',
        from: env.EMAIL_FROM,
        isDev: env.ENV !== 'production',
        provider: env.EMAIL_PROVIDER as 'smtp' | 'resend' | undefined,
        smtpBaseUrl,
      })
    } catch (error) {
      if (env.ENV !== 'production') {
        console.error('[password-reset] Failed to send password change notification:', error)
      }
    }
  }

  try {
    executionCtx.waitUntil(sendNotification())
  } catch {
    // executionCtx might not be available in some testing environments
    void sendNotification()
  }

  return context.json({ success: true }, 200)
}
