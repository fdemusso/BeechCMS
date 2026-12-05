// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Hono, type Context } from 'hono'
import { MfaCiphertextError, MfaNotConfiguredError } from '@beechcms/core'
import type { AppEnv } from '../../types'
import { emitSecurityEvent } from '../../shared/services/security-events/emit-security-event'
import { zodJson } from '../../shared/utils/zod-json'
import { confirmMfaRequestSchema, disableMfaRequestSchema, reauthRequestSchema, rejectInvalidBody } from './settings.schema'
import {
  CONFIRMATION_WINDOW_SECONDS,
  SECURITY_PROBLEMS,
  actorOf,
  currentSession,
  hasOpenConfirmationWindow,
  strongReauthFailure,
  verifyStrongReauth,
} from './strong-reauth'

type Problem = (typeof SECURITY_PROBLEMS)[keyof typeof SECURITY_PROBLEMS]

function refuse<P extends Problem>(context: Context<AppEnv>, problem: P) {
  return context.json(problem, problem.status)
}

/**
 * Account-security routes of the settings slice: the confirmation window and the two-factor enrolment.
 * Mounted under `/api/settings` by `settingsApp`.
 */
const settingsSecurityApp = new Hono<AppEnv>()
  /**
   * POST /api/settings/reauth
   * Strong re-authentication: opens the fixed confirmation window on the caller's session.
   */
  .post('/reauth', zodJson(reauthRequestSchema, rejectInvalidBody), async (context) => {
    const { sub: userId } = context.get('jwtPayload')
    const { password, code } = context.req.valid('json')

    const user = await context.get('userRepository').findById(userId)
    if (!user) return context.json({ error: 'User not found' }, 404)

    // Checked before any credential, so a token without a session spends no attempt.
    const session = await currentSession(context)
    if (!session) return refuse(context, SECURITY_PROBLEMS.sessionRequired)

    const reauth = await verifyStrongReauth(context, user, { password, code })
    if (reauth.outcome !== 'ok') return strongReauthFailure(context, reauth)

    const nowSeconds = context.get('clock').nowSeconds()
    const opened = await context
      .get('sessionRepository')
      .openConfirmationWindow(session.id, userId, nowSeconds + CONFIRMATION_WINDOW_SECONDS, nowSeconds)
    if (!opened) return refuse(context, SECURITY_PROBLEMS.sessionRequired)

    return context.json({ expiresIn: CONFIRMATION_WINDOW_SECONDS }, 200)
  })

  /**
   * GET /api/settings/mfa
   * The caller's two-factor status. Never returns secret material.
   */
  .get('/mfa', async (context) => {
    const { sub: userId } = context.get('jwtPayload')
    const status = await context.get('mfaService').getStatus(userId)
    return context.json({ status }, 200)
  })

  /**
   * POST /api/settings/mfa/enrolment
   * Starts (or restarts) a pending enrolment and answers with the only copy of the secret.
   */
  .post('/mfa/enrolment', async (context) => {
    const { sub: userId } = context.get('jwtPayload')

    const user = await context.get('userRepository').findById(userId)
    if (!user) return context.json({ error: 'User not found' }, 404)

    try {
      const started = await context.get('mfaService').startEnrolment(userId, user.email)
      if (started === 'already-active') return refuse(context, SECURITY_PROBLEMS.alreadyActive)
      return context.json({ secret: started.secret, otpauthUri: started.otpauthUri }, 200, { 'Cache-Control': 'no-store' })
    } catch (error) {
      if (error instanceof MfaNotConfiguredError) return refuse(context, SECURITY_PROBLEMS.notConfigured)
      throw error
    }
  })

  /**
   * POST /api/settings/mfa/enrolment/confirm
   * Activates the pending enrolment with its first code. Needs an open confirmation window.
   */
  .post('/mfa/enrolment/confirm', zodJson(confirmMfaRequestSchema, rejectInvalidBody), async (context) => {
    const { sub: userId } = context.get('jwtPayload')
    const { code } = context.req.valid('json')

    const user = await context.get('userRepository').findById(userId)
    if (!user) return context.json({ error: 'User not found' }, 404)

    const session = await currentSession(context)
    if (!session || !hasOpenConfirmationWindow(session, context.get('clock').nowSeconds())) {
      return refuse(context, SECURITY_PROBLEMS.reauthRequired)
    }

    try {
      const result = await context.get('mfaService').confirmEnrolment(userId, code, session.tokenHash)
      if (result === 'invalid-code') return refuse(context, SECURITY_PROBLEMS.invalidCode)
      if (result === 'no-pending') return refuse(context, SECURITY_PROBLEMS.noPending)
      emitSecurityEvent(context, { type: 'mfa_enabled', actor: actorOf(user) })
      return context.json({ status: 'active' as const }, 200)
    } catch (error) {
      if (error instanceof MfaNotConfiguredError) return refuse(context, SECURITY_PROBLEMS.notConfigured)
      if (error instanceof MfaCiphertextError) return refuse(context, SECURITY_PROBLEMS.unavailable)
      throw error
    }
  })

  /**
   * POST /api/settings/mfa/disable
   * Removes the enrolment. Always a fresh strong re-auth: the confirmation window is never accepted.
   */
  .post('/mfa/disable', zodJson(disableMfaRequestSchema, rejectInvalidBody), async (context) => {
    const { sub: userId } = context.get('jwtPayload')
    const { password, code } = context.req.valid('json')

    const user = await context.get('userRepository').findById(userId)
    if (!user) return context.json({ error: 'User not found' }, 404)

    const reauth = await verifyStrongReauth(context, user, { password, code })
    if (reauth.outcome !== 'ok') return strongReauthFailure(context, reauth)

    const session = await currentSession(context)
    const removed = await context.get('mfaService').disable(userId, session?.tokenHash ?? null)
    if (!removed) return refuse(context, SECURITY_PROBLEMS.notEnrolled)

    // Removing a pending enrolment needs the password alone and is not a security event.
    if (reauth.mfaStatus === 'active') emitSecurityEvent(context, { type: 'mfa_disabled', actor: actorOf(user) })
    return context.json({ status: 'none' as const }, 200)
  })

export { settingsSecurityApp }
