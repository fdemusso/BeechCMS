// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import type { EmailProvider } from '@beechcms/core'
import type { AppEnv, Env } from '../../types'

/**
 * Builds the email service of a project from the bindings of the Worker, or returns `null` when it cannot send, for
 * example because its key is not set. Called each time the Worker needs to know, so it must be cheap.
 */
export type EmailProviderFactory = (env: Env) => EmailProvider | null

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
  /** One of the built-in services, or the one the project passed as `BeechConfig.emailProvider`. */
  provider: 'smtp' | 'resend' | EmailProvider
  /** Empty for every service but `resend`. */
  apiKey: string
  from?: string
  smtpBaseUrl?: string
}

/**
 * The transport every email of the instance goes through, or `null` when none can deliver. Whatever reports email
 * as available and whatever sends it must ask here, or the two disagree.
 *
 * `EMAIL_PROVIDER=smtp` wins over everything: it is the local mailbox of a developer. Then `createProvider`, which
 * replaces Resend altogether: when it returns `null` there is no fallback. Then Resend, where `EMAIL_API_KEY` wins
 * over `RESEND_API_KEY`.
 */
export function resolveMailTransport(env: MailEnv, createProvider?: EmailProviderFactory): MailTransport | null {
  if (env.EMAIL_PROVIDER === 'smtp') {
    if (!env.SMTP_HOST) return null
    return { provider: 'smtp', apiKey: '', from: env.EMAIL_FROM, smtpBaseUrl: `http://${env.SMTP_HOST}:${env.SMTP_PORT ?? '8025'}` }
  }
  if (createProvider) {
    const provider = createProvider(env as Env)
    return provider ? { provider, apiKey: '', from: env.EMAIL_FROM } : null
  }
  const apiKey = env.EMAIL_API_KEY || env.RESEND_API_KEY
  return apiKey ? { provider: 'resend', apiKey, from: env.EMAIL_FROM } : null
}

/** `resolveMailTransport` for the Worker and the configuration that serve a request. */
export function mailTransportOf(context: Context<AppEnv>): MailTransport | null {
  return resolveMailTransport(context.env ?? {}, context.get('emailProviderFactory'))
}
