// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

interface MailEnv {
  EMAIL_PROVIDER?: string
  EMAIL_API_KEY?: string
  RESEND_API_KEY?: string
  EMAIL_FROM?: string
  SMTP_HOST?: string
  SMTP_PORT?: string
}

/** The transport part of the parameters that every `send…` function of this module takes. */
export interface MailTransport {
  provider: 'smtp' | 'resend'
  /** Empty with `smtp`, which takes no key. */
  apiKey: string
  from?: string
  smtpBaseUrl?: string
}

/**
 * The transport every email of the instance goes through, or `null` when none can deliver. Whatever reports email
 * as available and whatever sends it must ask here, or the two disagree.
 *
 * `EMAIL_API_KEY` wins over `RESEND_API_KEY` when both are set.
 */
export function resolveMailTransport(env: MailEnv): MailTransport | null {
  if (env.EMAIL_PROVIDER === 'smtp') {
    if (!env.SMTP_HOST) return null
    return { provider: 'smtp', apiKey: '', from: env.EMAIL_FROM, smtpBaseUrl: `http://${env.SMTP_HOST}:${env.SMTP_PORT ?? '8025'}` }
  }
  const apiKey = env.EMAIL_API_KEY || env.RESEND_API_KEY
  return apiKey ? { provider: 'resend', apiKey, from: env.EMAIL_FROM } : null
}
