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
 *   sendEmailChangeEmail      — invia al nuovo indirizzo il link che lo conferma
 *   sendSecurityNoticeEmail   — avvisa il titolare di un evento di sicurezza sul suo account
 *
 * ─── TIPI E UTILITY ESPORTATI ────────────────────────────────────────────────
 *   EmailLocale               — le lingue del dashboard (ACCOUNT_LANGUAGES in @beechcms/core)
 *   resolveMailTransport      — provider, chiave e mittente dall'ambiente, o null se l'email non è configurata
 *   mailTransportOf           — lo stesso, per la richiesta in corso
 *   EMAIL_RETRY_WINDOW_MS     — per quanto si riprova un invio, o una serie di invii in sequenza
 *   loggableReason            — il motivo di un errore senza indirizzi né link, per i log
 *   resolveEmailLocale        — prima lingua disponibile tra i candidati, altrimenti inglese
 *   PasswordResetEmailParams  — shape dei parametri per sendPasswordResetEmail
 *   EmailChangeEmailParams    — shape dei parametri per sendEmailChangeEmail
 *   SecurityNoticeEmailParams — shape dei parametri per sendSecurityNoticeEmail
 */

export { sendPasswordResetEmail, sendEmailChangeEmail, sendSecurityNoticeEmail, sendAutomationMail, sendInvitationEmail } from './email.service'
export { EMAIL_RETRY_WINDOW_MS, loggableReason, type DeliveryOptions } from './deliver'
export { mailTransportOf, resolveMailTransport, type EmailProviderFactory, type MailTransport } from './mail-transport'
export { escapeHtml } from './templates/shell'
export { resolveEmailLocale } from './email.types'
export type { SecurityNotice, SecurityNoticeKind } from './templates/security-notice'
export type {
  EmailLocale,
  PasswordResetEmailParams,
  EmailChangeEmailParams,
  SecurityNoticeEmailParams,
  AutomationMailParams,
  InvitationEmailParams,
} from './email.types'
