// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import type { ActivityActor } from '@beechcms/core'
import type { AppEnv } from '../../../types'
import { logActivity, requestOrigin } from '../activity-log/log-activity'

export type MfaVerifyFlow = 'login' | 'password-reset' | 'reauth'

export type SecurityEvent =
  | { type: 'mfa_verify_failed'; actor: ActivityActor; flow: MfaVerifyFlow }
  | { type: 'password_reset_with_mfa'; actor: ActivityActor }
  | { type: 'mfa_enabled'; actor: ActivityActor }
  | { type: 'mfa_disabled'; actor: ActivityActor }

/**
 * Records a security event. The single attachment point for later consumers (security emails):
 * fire-and-forget, never throws, never receives a code, secret, challenge or key.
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
    case 'password_reset_with_mfa':
      logActivity(context, {
        action: 'update', entityType: 'user', entityId: actor.id, actor,
        details: { op: 'password-reset', mfa: true, sessionsRevoked: true, ...requestOrigin(context) },
      })
      return
    case 'mfa_enabled':
      logActivity(context, {
        action: 'update', entityType: 'user', entityId: actor.id, actor,
        details: { op: 'mfa-enabled', sessionsRevoked: true, ...requestOrigin(context) },
      })
      return
    case 'mfa_disabled':
      logActivity(context, {
        action: 'update', entityType: 'user', entityId: actor.id, actor,
        details: { op: 'mfa-disabled', sessionsRevoked: true, ...requestOrigin(context) },
      })
      return
  }
}
