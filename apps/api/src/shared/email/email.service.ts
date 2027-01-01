// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { deliverEmail, type DeliveryOptions } from './deliver'
import { ResendEmailProvider } from './providers/resend'
import { SmtpEmailProvider } from './providers/smtp'
import { buildPasswordResetEmail } from './templates/password-reset'
import { buildEmailChangeEmail } from './templates/email-change'
import { buildSecurityNoticeEmail } from './templates/security-notice'
import { buildAutomationEmail } from './templates/automation-mail'
import { buildInvitationEmail } from './templates/invitation'
import type { EmailProvider } from '@beechcms/core'
import type { MailTransport } from './mail-transport'
import type {
  PasswordResetEmailParams,
  EmailChangeEmailParams,
  SecurityNoticeEmailParams,
  AutomationMailParams,
  InvitationEmailParams,
} from './email.types'

const DEFAULT_FROM = 'Beech CMS <onboarding@resend.dev>'

interface EmailProviderEnv {
  /** A built-in service, or the one of the project, used as it is; "resend" if absent */
  provider?: MailTransport['provider']
  /** Resend API key, used when provider is "resend" */
  apiKey?: string
  /** Mailpit base URL (e.g. http://localhost:8025), used when provider is "smtp" */
  smtpBaseUrl?: string
  isDev?: boolean
}

function createProvider(env: EmailProviderEnv): EmailProvider {
  if (typeof env.provider === 'object') return env.provider
  if (env.provider === 'smtp') {
    if (!env.smtpBaseUrl) throw new Error('SMTP provider selected but SMTP_HOST is missing')
    return new SmtpEmailProvider({ baseUrl: env.smtpBaseUrl })
  }
  return new ResendEmailProvider(env.apiKey ?? '', env.isDev ?? false)
}

interface Delivery extends EmailProviderEnv {
  to: string
  from?: string
  delivery?: DeliveryOptions
}

function deliver(params: Delivery, message: { subject: string; html: string }): Promise<void> {
  const email = { from: params.from ?? DEFAULT_FROM, to: [params.to], subject: message.subject, html: message.html }
  return deliverEmail(createProvider(params), email, params.delivery)
}

export async function sendPasswordResetEmail(params: PasswordResetEmailParams): Promise<void> {
  await deliver(params, buildPasswordResetEmail(params.resetUrl, params.locale))
}

export async function sendSecurityNoticeEmail(params: SecurityNoticeEmailParams): Promise<void> {
  await deliver(params, buildSecurityNoticeEmail(params.notice, params.locale))
}

export async function sendEmailChangeEmail(params: EmailChangeEmailParams): Promise<void> {
  await deliver(params, buildEmailChangeEmail(params.confirmUrl, params.lifetimeSeconds, params.locale))
}

export async function sendInvitationEmail(params: InvitationEmailParams): Promise<void> {
  await deliver(params, buildInvitationEmail(params.inviteUrl, params.roleName, params.scope, params.locale))
}

export async function sendAutomationMail(params: AutomationMailParams): Promise<void> {
  const message = buildAutomationEmail(params)
  await deliver({ ...params, to: message.to }, message)
}
