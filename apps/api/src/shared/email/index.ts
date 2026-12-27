// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public API — modulo email di Beech CMS
 *
 * Questo è l'UNICO file da importare da codice esterno a questa feature.
 * I dettagli implementativi interni (provider, template, shell) sono privati
 * alla slice e non devono mai essere importati direttamente dall'esterno.
 *
 * ─── FUNZIONI ESPORTATE ───────────────────────────────────────────────────────
 *   sendPasswordResetEmail    — invia l'email con il link di reset
 *   sendPasswordChangedEmail  — invia la notifica "password modificata"
 *
 * ─── TIPI E UTILITY ESPORTATI ────────────────────────────────────────────────
 *   EmailLocale               — 'en' | 'it'  (aggiungere lingue in email.types.ts)
 *   resolveMailTransport      — provider, chiave e mittente dall'ambiente, o null se l'email non è configurata
 *   resolveEmailLocale        — resolver sicuro per locale da input non verificato
 *   PasswordResetEmailParams  — shape dei parametri per sendPasswordResetEmail
 *   PasswordChangedEmailParams — shape dei parametri per sendPasswordChangedEmail
 */

export { sendPasswordResetEmail, sendPasswordChangedEmail, sendAutomationMail, sendInvitationEmail } from './email.service'
export { resolveMailTransport } from './mail-transport'
export { escapeHtml } from './templates/shell'
export {
  resolveEmailLocale,
  SUPPORTED_EMAIL_LOCALES,
} from './email.types'
export type {
  EmailLocale,
  PasswordResetEmailParams,
  PasswordChangedEmailParams,
  AutomationMailParams,
  InvitationEmailParams,
} from './email.types'
