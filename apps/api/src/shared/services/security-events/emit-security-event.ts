// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import type { ActivityActor } from '@beechcms/core'
import type { AppEnv } from '../../../types'
import { logActivity, requestOrigin } from '../activity-log/log-activity'
import { sendSecurityNotice } from './send-security-notice'

export type MfaVerifyFlow = 'login' | 'password-reset' | 'reauth'

/** Where a password is checked: the two share one attempt window. */
type PasswordCheckFlow = 'login' | 'reauth'

export type SecurityEvent =
  | { type: 'mfa_verify_failed'; actor: ActivityActor; flow: MfaVerifyFlow }
  /** The second-factor window just filled up. Once per window. */
  | { type: 'mfa_locked'; actor: ActivityActor; flow: MfaVerifyFlow }
  /** The password window just filled up. Once per window. */
  | { type: 'password_locked'; actor: ActivityActor; flow: PasswordCheckFlow }
  | { type: 'password_changed'; actor: ActivityActor }
  /** `locale` is the language of the reset page, for an account with no language recorded. */
  | { type: 'password_reset'; actor: ActivityActor; withMfa: boolean; locale?: unknown }
  | { type: 'mfa_enabled'; actor: ActivityActor }
  | { type: 'mfa_disabled'; actor: ActivityActor }

/**
 * Records a security event and, for the ones the owner must know about, emails them. Fire-and-forget: never
 * throws, never delays the response, never receives a code, secret, challenge or key.
 */
export function emitSecurityEvent(context: Context<AppEnv>, event: SecurityEvent): void {
  const { actor } = event

  switch (event.type) {
    case 'mfa_verify_failed':
      if (event.flow === 'login') {
        logActivity(context, {
          action: 'login_failed', entityType: 'auth', entityId: actor.id, actor,
          details: { ...requestOrigin(context), reason: 'wrong-code' },
        })
      } else {
        logActivity(context, {
          action: 'security_alert', entityType: 'auth', entityId: actor.id, actor,
          details: { ...requestOrigin(context), reason: 'wrong-code', op: event.flow },
        })
      }
      return
    case 'mfa_locked':
      logActivity(context, {
        action: 'security_alert', entityType: 'auth', entityId: actor.id, actor,
        details: { ...requestOrigin(context), reason: 'code-locked', op: event.flow },
      })
      sendSecurityNotice(context, 'code-locked', actor.id)
      return
    case 'password_locked':
      logActivity(context, {
        action: 'security_alert', entityType: 'auth', entityId: actor.id, actor,
        details: { ...requestOrigin(context), reason: 'password-locked', op: event.flow },
      })
      sendSecurityNotice(context, 'password-locked', actor.id)
      return
    case 'password_changed':
      // Never the password itself: only that it changed, and that the other sessions were signed out.
      logActivity(context, {
        action: 'update', entityType: 'user', entityId: actor.id, actor,
        details: { op: 'password', sessionsRevoked: true, ...requestOrigin(context) },
      })
      sendSecurityNotice(context, 'password-changed', actor.id)
      return
    case 'password_reset':
      logActivity(context, {
        action: 'update', entityType: 'user', entityId: actor.id, actor,
        details: { op: 'password-reset', ...(event.withMfa ? { mfa: true } : {}), sessionsRevoked: true, ...requestOrigin(context) },
      })
      sendSecurityNotice(context, 'password-reset', actor.id, event.locale)
      return
    case 'mfa_enabled':
      logActivity(context, {
        action: 'update', entityType: 'user', entityId: actor.id, actor,
        details: { op: 'mfa-enabled', sessionsRevoked: true, ...requestOrigin(context) },
      })
      sendSecurityNotice(context, 'mfa-enabled', actor.id)
      return
    case 'mfa_disabled':
      logActivity(context, {
        action: 'update', entityType: 'user', entityId: actor.id, actor,
        details: { op: 'mfa-disabled', sessionsRevoked: true, ...requestOrigin(context) },
      })
      sendSecurityNotice(context, 'mfa-disabled', actor.id)
      return
  }
}
