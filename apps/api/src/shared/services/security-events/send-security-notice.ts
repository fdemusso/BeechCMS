// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import type { AppEnv } from '../../../types'
import { resolveEmailLocale, resolveMailTransport, sendSecurityNoticeEmail, type SecurityNoticeKind } from '../../email'
import { runInBackground } from '../../utils/run-in-background'
import { requestOrigin } from '../activity-log/log-activity'

interface SecurityNoticeOptions {
  /** Language of the page the request came from, for an account with no language recorded. */
  requestLocale?: unknown
  /** Where to write, when it is not the address the account has now: the old one, after a change of address. */
  to?: string
}

/**
 * Emails the owner of `userId` about a security event, after the response. Without a mail transport nothing is
 * sent, and a failure is only logged: the operation being reported has already happened.
 */
export function sendSecurityNotice(context: Context<AppEnv>, kind: SecurityNoticeKind, userId: string, options: SecurityNoticeOptions = {}): void {
  const transport = resolveMailTransport(context.env ?? {})
  if (!transport) return

  const occurredAt = context.get('clock').now()
  const { ip, country, city } = requestOrigin(context)
  const baseUrl = (context.env.APP_URL ?? new URL(context.req.url).origin).replace(/\/$/, '')

  runInBackground(context, async () => {
    try {
      const user = await context.get('userRepository').findById(userId)
      // A deactivated account cannot sign in, so there is nothing for its owner to protect.
      if (!user?.isActive) return

      const site = await context.get('siteSettingsRepository').getAll()
      await sendSecurityNoticeEmail({
        to: options.to ?? user.email,
        locale: resolveEmailLocale(user.language, options.requestLocale, site.defaultLanguage),
        notice: { kind, occurredAt, timezone: site.timezone, origin: { ip, country, city }, forgotPasswordUrl: `${baseUrl}/admin/forgot-password` },
        ...transport,
      })
    } catch (error) {
      // `isDev` stays off, so the provider's message holds a status and never the address.
      console.error(`[security-notice] Failed to send '${kind}':`, error instanceof Error ? error.message : 'unknown error')
    }
  })
}
