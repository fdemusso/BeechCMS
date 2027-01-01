// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { EmailLocale } from '../email.types'
import { buildEmailShell } from './shell'

interface EmailChangeCopy {
  subject: string
  title: string
  body: (lifetime: string) => string
  ctaLabel: string
  footer: string
}

const COPY: Record<EmailLocale, EmailChangeCopy> = {
  en: {
    subject: 'Confirm your new email for Beech CMS',
    title: 'Confirm your new email',
    body: (lifetime) => `Someone asked to use this address for their Beech CMS account. If it was you, open the link and confirm. If you are asked to sign in, use your current email: this one works only after you confirm. The link expires in ${lifetime}.`,
    ctaLabel: 'Confirm email',
    footer: "If you didn't request this, you can safely ignore this email.",
  },
  it: {
    subject: 'Conferma la tua nuova email per Beech CMS',
    title: 'Conferma la tua nuova email',
    body: (lifetime) => `Qualcuno ha chiesto di usare questo indirizzo per il proprio account Beech CMS. Se sei stato tu, apri il link e conferma. Se ti viene chiesto di accedere, usa la tua email attuale: questa funziona solo dopo la conferma. Il link scade tra ${lifetime}.`,
    ctaLabel: 'Conferma email',
    footer: 'Se non hai richiesto questo, puoi ignorare questa email in tutta sicurezza.',
  },
  es: {
    subject: 'Confirma tu nuevo correo para Beech CMS',
    title: 'Confirma tu nuevo correo',
    body: (lifetime) => `Alguien ha pedido usar esta dirección para su cuenta de Beech CMS. Si has sido tú, abre el enlace y confirma. Si se te pide iniciar sesión, usa tu correo actual: este solo funciona después de confirmarlo. El enlace caduca en ${lifetime}.`,
    ctaLabel: 'Confirmar correo',
    footer: 'Si no lo has solicitado, puedes ignorar este correo.',
  },
  de: {
    subject: 'Bestätigen Sie Ihre neue E-Mail-Adresse für Beech CMS',
    title: 'Bestätigen Sie Ihre neue E-Mail-Adresse',
    body: (lifetime) => `Jemand möchte diese Adresse für sein Beech CMS-Konto verwenden. Wenn Sie das waren, öffnen Sie den Link und bestätigen Sie. Wenn Sie sich anmelden müssen, verwenden Sie Ihre aktuelle E-Mail-Adresse: Diese hier gilt erst nach der Bestätigung. Der Link läuft in ${lifetime} ab.`,
    ctaLabel: 'E-Mail-Adresse bestätigen',
    footer: 'Wenn Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren.',
  },
  fr: {
    subject: 'Confirmez votre nouvelle adresse e-mail pour Beech CMS',
    title: 'Confirmez votre nouvelle adresse e-mail',
    body: (lifetime) => `Quelqu'un a demandé à utiliser cette adresse pour son compte Beech CMS. Si c'est vous, ouvrez le lien et confirmez. Si l'on vous demande de vous connecter, utilisez votre adresse e-mail actuelle : celle-ci ne fonctionne qu'après la confirmation. Le lien expire dans ${lifetime}.`,
    ctaLabel: "Confirmer l'adresse e-mail",
    footer: "Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet e-mail.",
  },
}

/** "1 hour" in the reader's language; minutes when the lifetime is not a whole number of hours. */
function formatLifetime(seconds: number, locale: EmailLocale): string {
  const inHours = seconds % 3600 === 0
  return new Intl.NumberFormat(locale, { style: 'unit', unit: inHours ? 'hour' : 'minute', unitDisplay: 'long' })
    .format(inHours ? seconds / 3600 : Math.round(seconds / 60))
}

/**
 * Builds the email that asks the owner of a new address to confirm it. It does not name the account: whoever reads
 * it may be a stranger, when the address was mistyped.
 */
export function buildEmailChangeEmail(confirmUrl: string, lifetimeSeconds: number, locale: EmailLocale): { subject: string; html: string } {
  const copy = COPY[locale]
  return {
    subject: copy.subject,
    html: buildEmailShell(locale, {
      title: copy.title,
      body: copy.body(formatLifetime(lifetimeSeconds, locale)),
      cta: { label: copy.ctaLabel, href: confirmUrl },
      footer: copy.footer,
    }),
  }
}
