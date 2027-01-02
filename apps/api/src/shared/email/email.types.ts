// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { parseAccountLanguage, type AccountLanguage } from '@beechcms/core'
import type { DeliveryOptions } from './deliver'
import type { MailTransport } from './mail-transport'
import type { SecurityNotice } from './templates/security-notice'

/**
 * Shared types for the Beech CMS email module.
 *
 * All types used across provider, service, and templates are defined here
 * so that each layer remains decoupled from the others.
 */

// ── Locale ────────────────────────────────────────────────────────────────────

/**
 * Languages of the email templates: the ones a user can choose for the Dashboard. A language added to
 * `ACCOUNT_LANGUAGES` fails the build until every `COPY` object in `templates/` has it.
 */
export type EmailLocale = AccountLanguage

/**
 * The language of an email, from the candidates in order of preference (the account's own language, the one of
 * the request, the site's default). The first one with a template wins; English when none has.
 */
export function resolveEmailLocale(...candidates: unknown[]): EmailLocale {
  for (const candidate of candidates) {
    const language = parseAccountLanguage(candidate)
    if (language) return language
  }
  return 'en'
}

// ── Service function parameters ───────────────────────────────────────────────

/**
 * Shared parameters for every email sending function in `email.service.ts`.
 * Specific functions extend this type with the additional fields
 * required for their respective templates.
 */
interface BaseEmailParams {
  /** Main recipient address. */
  to: string
  /** Email body language. Use `resolveEmailLocale()` before passing it here. */
  locale: EmailLocale
  /**
   * Resend API key (or the active provider's key). Must be non-empty —
   * the caller is responsible for validating it before invoking the service.
   */
  apiKey: string
  /**
   * Sender address in RFC 5321 format.
   * Default: "Beech CMS <onboarding@resend.dev>" (Resend test sender).
   * In production, set a verified address via the
   * `EMAIL_FROM` environment variable.
   */
  from?: string
  /**
   * When `true`, the error of a refused email quotes the explanation of Resend.
   * In production it holds the status and the name of the error.
   */
  isDev?: boolean
}

/** Parameters for the password reset email — adds the reset URL. */
export interface PasswordResetEmailParams extends BaseEmailParams {
  /**
   * Complete URL that the user clicks to set the new password.
   * Contains the token in plain text as a query param `?token=<uuid>`.
   * Constructed by the caller as `${APP_URL}/reset-password?token=${token}`.
   */
  resetUrl: string
  provider?: MailTransport['provider']
  smtpBaseUrl?: string
}

/** Parameters for the security notices — adds what happened, when and from where. */
export interface SecurityNoticeEmailParams extends BaseEmailParams {
  notice: SecurityNotice
  provider?: MailTransport['provider']
  smtpBaseUrl?: string
}

/** Parameters for the confirmation of a new account address. */
export interface EmailChangeEmailParams extends BaseEmailParams {
  /** Complete confirmation URL, `?token=<opaque hex>`. */
  confirmUrl: string
  /** How long the link works, as the email states it. */
  lifetimeSeconds: number
  provider?: MailTransport['provider']
  smtpBaseUrl?: string
}

/** Parameters for the invitation email — adds the activation URL and what it grants. */
export interface InvitationEmailParams extends BaseEmailParams {
  /** Complete activation URL, `?token=<opaque hex>`. */
  inviteUrl: string
  /** `roles.name` of the pre-assigned role. */
  roleName: string
  /** Seed slug, or `'*'` for all content. */
  scope: string
  provider?: MailTransport['provider']
  smtpBaseUrl?: string
}

export interface AutomationMailParams {
  to: string
  subject: string
  /** Plain text or HTML — passed verbatim to provider. */
  body: string
  apiKey?: string
  from?: string
  provider?: MailTransport['provider']
  smtpBaseUrl?: string
  delivery?: DeliveryOptions
}
