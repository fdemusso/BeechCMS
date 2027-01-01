// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Hono, type Context } from 'hono'
import { sha256hex } from '@beechcms/core'
import type { AppEnv } from '../../types'
import { resolveEmailLocale, resolveMailTransport, sendEmailChangeEmail, type MailTransport } from '../../shared/email'
import { logActivity } from '../../shared/services/activity-log/log-activity'
import { emitSecurityEvent } from '../../shared/services/security-events/emit-security-event'
import { generateOpaqueToken } from '../../shared/utils/opaque-token'
import { runInBackground } from '../../shared/utils/run-in-background'
import { zodJson } from '../../shared/utils/zod-json'
import { confirmEmailChangeSchema, rejectInvalidBody, requestEmailChangeSchema } from './settings.schema'
import { SECURITY_PROBLEMS, actorOf, currentSession, hasOpenConfirmationWindow, strongReauthFailure, verifyStrongReauth } from './strong-reauth'

/** How long the confirmation link works. The email and the Dashboard both state the duration from here. */
export const EMAIL_CHANGE_LINK_TTL_SECONDS = 60 * 60

/**
 * Sends the confirmation link after the response. An address that belongs to another account gets none, and that is
 * checked only here: neither the answer nor its timing tells the caller that the address is in use.
 */
function sendConfirmationLink(context: Context<AppEnv>, transport: MailTransport, userId: string, newEmail: string, token: string): void {
  const baseUrl = (context.env.APP_URL ?? new URL(context.req.url).origin).replace(/\/$/, '')

  runInBackground(context, async () => {
    try {
      const users = context.get('userRepository')
      if (await users.emailBelongsToAnotherUser(newEmail, userId)) return

      const [user, site] = await Promise.all([users.findById(userId), context.get('siteSettingsRepository').getAll()])
      await sendEmailChangeEmail({
        to: newEmail,
        locale: resolveEmailLocale(user?.language, site.defaultLanguage),
        confirmUrl: `${baseUrl}/admin/confirm-email?token=${token}`,
        lifetimeSeconds: EMAIL_CHANGE_LINK_TTL_SECONDS,
        ...transport,
      })
    } catch (error) {
      // `isDev` stays off, so the provider's message holds a status and never the address.
      console.error('[email-change] Failed to send the confirmation link:', error instanceof Error ? error.message : 'unknown error')
    }
  })
}

/**
 * Change of the caller's own email: the new address counts only once the link sent to it is used.
 * Mounted under `/api/settings` by `settingsApp`.
 */
const settingsEmailChangeApp = new Hono<AppEnv>()
  /**
   * GET /api/settings/email-change
   * The request waiting for confirmation, or null.
   */
  .get('/email-change', async (context) => {
    const { sub: userId } = context.get('jwtPayload')
    const pending = await context.get('emailChangeRepository').findPending(userId, context.get('clock').nowSeconds())
    return context.json({ pending }, 200)
  })

  /**
   * POST /api/settings/email-change
   * Sends a confirmation link to the new address, inside an open confirmation window or after strong re-auth.
   * The account keeps its address. A new request replaces the one before.
   */
  .post('/email-change', zodJson(requestEmailChangeSchema, rejectInvalidBody), async (context) => {
    const { sub: userId } = context.get('jwtPayload')
    const { newEmail, currentPassword, mfaCode } = context.req.valid('json')

    const transport = resolveMailTransport(context.env ?? {})
    if (!transport) return context.json(SECURITY_PROBLEMS.emailNotConfigured, 503)

    const user = await context.get('userRepository').findById(userId)
    if (!user) return context.json({ error: 'User not found' }, 404)
    if (newEmail === user.email.trim().toLowerCase()) return context.json(SECURITY_PROBLEMS.emailUnchanged, 400)

    const session = await currentSession(context)
    if (!session) return context.json(SECURITY_PROBLEMS.sessionRequired, 403)
    const nowSeconds = context.get('clock').nowSeconds()
    if (!hasOpenConfirmationWindow(session, nowSeconds)) {
      if (!currentPassword) return context.json(SECURITY_PROBLEMS.reauthRequired, 403)
      const reauth = await verifyStrongReauth(context, user, { password: currentPassword, code: mfaCode })
      if (reauth.outcome !== 'ok') return strongReauthFailure(context, reauth)
    }

    // Every request can send an email to an address of the caller's choice.
    const limit = await context.get('rateLimiters').getLimiter('emailChangeAccount').checkLimit(userId)
    if (!limit.isAllowed) {
      return context.json(SECURITY_PROBLEMS.rateLimited, 429, { 'Retry-After': String(limit.retryAfterSeconds ?? 1) })
    }

    const token = generateOpaqueToken()
    const pending = { newEmail, expiresAt: nowSeconds + EMAIL_CHANGE_LINK_TTL_SECONDS }
    await context.get('emailChangeRepository').replacePending({ userId, tokenHash: await sha256hex(token), ...pending })

    emitSecurityEvent(context, { type: 'email_change_requested', actor: actorOf(user) })
    sendConfirmationLink(context, transport, userId, newEmail, token)
    return context.json({ pending }, 200)
  })

  /**
   * DELETE /api/settings/email-change
   * Drops the pending request: its link stops working. Answers the same when there is none.
   */
  .delete('/email-change', async (context) => {
    const { sub: userId } = context.get('jwtPayload')
    const cancelled = await context.get('emailChangeRepository').cancel(userId)
    if (cancelled) logActivity(context, { action: 'update', entityType: 'user', entityId: userId, details: { op: 'email-change-cancelled' } })
    return context.json({ success: true }, 200)
  })

  /**
   * POST /api/settings/email-change/confirm
   * Uses the link. Only a session of the account that asked can, so a mistyped address gives its owner nothing;
   * that session stays signed in and the others are closed.
   */
  .post('/email-change/confirm', zodJson(confirmEmailChangeSchema, rejectInvalidBody), async (context) => {
    const { sub: userId } = context.get('jwtPayload')
    const { token } = context.req.valid('json')

    const user = await context.get('userRepository').findById(userId)
    if (!user) return context.json({ error: 'User not found' }, 404)
    const session = await currentSession(context)
    if (!session) return context.json(SECURITY_PROBLEMS.sessionRequired, 403)

    const email = await context.get('emailChangeRepository').confirm({
      userId,
      tokenHash: await sha256hex(token),
      keepSessionTokenHash: session.tokenHash,
      nowTimestamp: context.get('clock').nowSeconds(),
    })
    if (email === null) return context.json(SECURITY_PROBLEMS.emailChangeInvalid, 400)

    // `user` was read before the change, so the notice goes to the old address.
    emitSecurityEvent(context, { type: 'email_changed', actor: actorOf(user) })
    return context.json({ email }, 200)
  })

export { settingsEmailChangeApp }
