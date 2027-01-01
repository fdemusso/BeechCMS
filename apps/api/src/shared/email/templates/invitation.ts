// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { GLOBAL_SCOPE } from '@beechcms/core'
import type { EmailLocale } from '../email.types'
import { buildEmailShell, escapeHtml } from './shell'

const COPY: Record<EmailLocale, {
  subject: string
  title: string
  body: (roleName: string, scopeLabel: string) => string
  /** Stands for the global scope `'*'`; every other scope is shown by its slug. */
  allContent: string
  ctaLabel: string
  footer: string
}> = {
  en: {
    subject: 'You have been invited to Beech CMS',
    title: 'Activate your account',
    body: (roleName, scopeLabel) =>
      `You have been invited to Beech CMS as <strong>${escapeHtml(roleName)}</strong> on <strong>${escapeHtml(scopeLabel)}</strong>. Click the button below to set your password and activate your account. This link expires in 72 hours and can be used once.`,
    allContent: 'all content',
    ctaLabel: 'Activate account',
    footer: "If you weren't expecting this invitation, you can safely ignore this email.",
  },
  it: {
    subject: 'Sei stato invitato su Beech CMS',
    title: 'Attiva il tuo account',
    body: (roleName, scopeLabel) =>
      `Sei stato invitato su Beech CMS come <strong>${escapeHtml(roleName)}</strong> su <strong>${escapeHtml(scopeLabel)}</strong>. Clicca il pulsante qui sotto per impostare la password e attivare il tuo account. Questo link scade tra 72 ore e può essere usato una sola volta.`,
    allContent: 'tutti i contenuti',
    ctaLabel: 'Attiva account',
    footer: 'Se non ti aspettavi questo invito, puoi ignorare questa email in tutta sicurezza.',
  },
  es: {
    subject: 'Te han invitado a Beech CMS',
    title: 'Activa tu cuenta',
    body: (roleName, scopeLabel) =>
      `Te han invitado a Beech CMS como <strong>${escapeHtml(roleName)}</strong> en <strong>${escapeHtml(scopeLabel)}</strong>. Haz clic en el botón de abajo para elegir tu contraseña y activar tu cuenta. Este enlace caduca en 72 horas y solo se puede usar una vez.`,
    allContent: 'todo el contenido',
    ctaLabel: 'Activar cuenta',
    footer: 'Si no esperabas esta invitación, puedes ignorar este correo.',
  },
  de: {
    subject: 'Sie wurden zu Beech CMS eingeladen',
    title: 'Aktivieren Sie Ihr Konto',
    body: (roleName, scopeLabel) =>
      `Sie wurden zu Beech CMS als <strong>${escapeHtml(roleName)}</strong> für <strong>${escapeHtml(scopeLabel)}</strong> eingeladen. Klicken Sie auf die Schaltfläche unten, um Ihr Passwort festzulegen und Ihr Konto zu aktivieren. Dieser Link läuft in 72 Stunden ab und kann nur einmal verwendet werden.`,
    allContent: 'alle Inhalte',
    ctaLabel: 'Konto aktivieren',
    footer: 'Wenn Sie diese Einladung nicht erwartet haben, können Sie diese E-Mail ignorieren.',
  },
  fr: {
    subject: 'Vous avez été invité sur Beech CMS',
    title: 'Activez votre compte',
    body: (roleName, scopeLabel) =>
      `Vous avez été invité sur Beech CMS comme <strong>${escapeHtml(roleName)}</strong> sur <strong>${escapeHtml(scopeLabel)}</strong>. Cliquez sur le bouton ci-dessous pour choisir votre mot de passe et activer votre compte. Ce lien expire dans 72 heures et ne peut être utilisé qu'une seule fois.`,
    allContent: 'tout le contenu',
    ctaLabel: 'Activer le compte',
    footer: "Si vous n'attendiez pas cette invitation, vous pouvez ignorer cet e-mail.",
  },
}

/**
 * @param inviteUrl  `${APP_URL}/admin/accept-invite?token=<opaque hex>` — built by the
 *                   caller and embedded verbatim in the CTA; the token is generated
 *                   internally by `generateOpaqueToken()` (hex only).
 * @param roleName   `roles.name` of the pre-assigned role.
 * @param scope      The seed slug, or `'*'` for all content.
 */
export function buildInvitationEmail(
  inviteUrl: string,
  roleName: string,
  scope: string,
  locale: EmailLocale,
): { subject: string; html: string } {
  const c = COPY[locale]
  return {
    subject: c.subject,
    html: buildEmailShell(locale, {
      title: c.title,
      body: c.body(roleName, scope === GLOBAL_SCOPE ? c.allContent : scope),
      cta: { label: c.ctaLabel, href: inviteUrl },
      footer: c.footer,
    }),
  }
}
