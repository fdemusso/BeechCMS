// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { EmailLocale } from '../email.types'
import { buildEmailShell } from './shell'

/** What happened on the account. Every kind is sent to its owner only. */
export type SecurityNoticeKind =
  | 'password-changed'
  | 'password-reset'
  | 'email-change-requested'
  | 'email-changed'
  | 'mfa-enabled'
  | 'mfa-disabled'
  | 'password-locked'
  | 'code-locked'

export interface SecurityNotice {
  kind: SecurityNoticeKind
  /** When it happened, in milliseconds since the epoch. */
  occurredAt: number
  /** IANA name of the site's timezone. An unknown one falls back to UTC. */
  timezone: string
  /** Where the request came from. Country is the two-letter code. */
  origin: { ip: string; country?: string; city?: string }
  /** The page that sends a reset link. It carries no token, so the email opens nothing by itself. */
  forgotPasswordUrl: string
}

interface NoticeCopy {
  subject: string
  title: string
  body: string
  warning: string
}

interface SharedCopy {
  when: string
  from: string
  resetLabel: string
  footer: string
}

/**
 * Cases where a reset would not help and only an administrator can: with an authenticator that is not the owner's it
 * would stop at the code, and after a change of email the link would go to the new address.
 */
const KINDS_WITHOUT_RESET: ReadonlySet<SecurityNoticeKind> = new Set(['mfa-enabled', 'email-changed'])

const SHARED: Record<EmailLocale, SharedCopy> = {
  en: {
    when: 'When',
    from: 'From',
    resetLabel: 'Reset password',
    footer: 'This is an automated security notification. Do not reply to this email.',
  },
  it: {
    when: 'Quando',
    from: 'Da',
    resetLabel: 'Reimposta password',
    footer: 'Questa è una notifica di sicurezza automatica. Non rispondere a questa email.',
  },
  es: {
    when: 'Cuándo',
    from: 'Desde',
    resetLabel: 'Restablecer contraseña',
    footer: 'Esta es una notificación de seguridad automática. No respondas a este correo.',
  },
  de: {
    when: 'Wann',
    from: 'Von',
    resetLabel: 'Passwort zurücksetzen',
    footer: 'Dies ist eine automatische Sicherheitsbenachrichtigung. Bitte antworten Sie nicht auf diese E-Mail.',
  },
  fr: {
    when: 'Quand',
    from: 'Depuis',
    resetLabel: 'Réinitialiser le mot de passe',
    footer: 'Ceci est une notification de sécurité automatique. Ne répondez pas à cet e-mail.',
  },
}

const COPY: Record<EmailLocale, Record<SecurityNoticeKind, NoticeCopy>> = {
  en: {
    'password-changed': {
      subject: 'Your Beech CMS password has been changed',
      title: 'Your password has been changed',
      body: 'The password of your Beech CMS account was changed from its settings, and your other sessions were signed out. If you did this, no action is needed.',
      warning: 'If it was not you, reset your password now and tell your administrator.',
    },
    'password-reset': {
      subject: 'Your Beech CMS password has been reset',
      title: 'Your password has been reset',
      body: 'The password of your Beech CMS account was reset through the link sent to this address, and all your sessions were signed out. If you did this, no action is needed.',
      warning: 'If it was not you, someone may be able to read your email. Secure your mailbox first, then reset your password and tell your administrator.',
    },
    'email-change-requested': {
      subject: 'Someone asked to change the email of your Beech CMS account',
      title: 'A change of email was requested',
      body: 'A confirmation link was sent to a new address for your Beech CMS account. Until it is used, you still sign in with this address. If you did this, no action is needed.',
      warning: 'If it was not you, reset your password now: this also cancels the request. Then tell your administrator: whoever did it knows your password.',
    },
    'email-changed': {
      subject: 'The email of your Beech CMS account has been changed',
      title: 'Your email has been changed',
      body: 'Your Beech CMS account now uses another email address, and your other sessions were signed out. This address can no longer be used to sign in or to reset the password. If you did this, no action is needed.',
      warning: 'If it was not you, tell your administrator immediately: only they can give you back access to the account.',
    },
    'mfa-enabled': {
      subject: 'Two-factor authentication is on for your Beech CMS account',
      title: 'Two-factor authentication is on',
      body: 'Signing in to your Beech CMS account now also asks for a code from an authenticator app. If you did this, no action is needed.',
      warning: 'If it was not you, tell your administrator immediately: whoever did it knows your password.',
    },
    'mfa-disabled': {
      subject: 'Two-factor authentication is off for your Beech CMS account',
      title: 'Two-factor authentication is off',
      body: 'Your Beech CMS account is now protected by the password alone. If you did this, no action is needed.',
      warning: 'If it was not you, reset your password now and tell your administrator: whoever did it knows your password.',
    },
    'password-locked': {
      subject: 'Too many wrong passwords for your Beech CMS account',
      title: 'Too many wrong passwords',
      body: 'A wrong password was entered too many times for your Beech CMS account, so password checks are blocked for up to 15 minutes. If it was you, wait or reset your password: a reset lifts the block at once.',
      warning: 'If it was not you, someone is trying to guess your password. If you use it elsewhere or it is easy to guess, change it.',
    },
    'code-locked': {
      subject: 'Too many wrong two-factor codes for your Beech CMS account',
      title: 'Too many wrong two-factor codes',
      body: 'A wrong two-factor code was entered too many times for your Beech CMS account, so codes are blocked for up to 15 minutes. If it was you, wait and try again.',
      warning: 'If it was not you, someone probably knows your password. Once the block ends, reset it and tell your administrator.',
    },
  },
  it: {
    'password-changed': {
      subject: 'La tua password Beech CMS è stata cambiata',
      title: 'La tua password è stata cambiata',
      body: 'La password del tuo account Beech CMS è stata cambiata dalle impostazioni e le tue altre sessioni sono state chiuse. Se sei stato tu, non devi fare nulla.',
      warning: 'Se non sei stato tu, reimposta subito la password e avvisa il tuo amministratore.',
    },
    'password-reset': {
      subject: 'La tua password Beech CMS è stata reimpostata',
      title: 'La tua password è stata reimpostata',
      body: 'La password del tuo account Beech CMS è stata reimpostata con il link inviato a questo indirizzo e tutte le tue sessioni sono state chiuse. Se sei stato tu, non devi fare nulla.',
      warning: 'Se non sei stato tu, qualcuno potrebbe leggere le tue email. Metti prima al sicuro la casella di posta, poi reimposta la password e avvisa il tuo amministratore.',
    },
    'email-change-requested': {
      subject: "È stato chiesto di cambiare l'email del tuo account Beech CMS",
      title: 'È stato chiesto un cambio di email',
      body: 'È stato inviato un link di conferma a un nuovo indirizzo per il tuo account Beech CMS. Finché non viene usato, accedi ancora con questo indirizzo. Se sei stato tu, non devi fare nulla.',
      warning: 'Se non sei stato tu, reimposta subito la password: così annulli anche la richiesta. Poi avvisa il tuo amministratore: chi ha fatto la richiesta conosce la tua password.',
    },
    'email-changed': {
      subject: "L'email del tuo account Beech CMS è stata cambiata",
      title: 'La tua email è stata cambiata',
      body: 'Il tuo account Beech CMS ora usa un altro indirizzo email e le tue altre sessioni sono state chiuse. Questo indirizzo non serve più per accedere né per reimpostare la password. Se sei stato tu, non devi fare nulla.',
      warning: "Se non sei stato tu, avvisa subito il tuo amministratore: solo lui può ridarti l'accesso all'account.",
    },
    'mfa-enabled': {
      subject: "L'autenticazione a due fattori è attiva sul tuo account Beech CMS",
      title: "L'autenticazione a due fattori è attiva",
      body: "Per accedere al tuo account Beech CMS ora serve anche un codice di un'app di autenticazione. Se sei stato tu, non devi fare nulla.",
      warning: "Se non sei stato tu, avvisa subito il tuo amministratore: chi l'ha attivata conosce la tua password.",
    },
    'mfa-disabled': {
      subject: "L'autenticazione a due fattori è disattivata sul tuo account Beech CMS",
      title: "L'autenticazione a due fattori è disattivata",
      body: 'Il tuo account Beech CMS ora è protetto solo dalla password. Se sei stato tu, non devi fare nulla.',
      warning: "Se non sei stato tu, reimposta subito la password e avvisa il tuo amministratore: chi l'ha disattivata conosce la tua password.",
    },
    'password-locked': {
      subject: 'Troppe password errate per il tuo account Beech CMS',
      title: 'Troppe password errate',
      body: 'Per il tuo account Beech CMS è stata inserita troppe volte una password errata, quindi la verifica della password è bloccata per un massimo di 15 minuti. Se sei stato tu, attendi oppure reimposta la password: così il blocco termina subito.',
      warning: 'Se non sei stato tu, qualcuno sta provando a indovinare la tua password. Se la usi anche altrove o è facile da indovinare, cambiala.',
    },
    'code-locked': {
      subject: 'Troppi codici a due fattori errati per il tuo account Beech CMS',
      title: 'Troppi codici a due fattori errati',
      body: 'Per il tuo account Beech CMS è stato inserito troppe volte un codice a due fattori errato, quindi i codici sono bloccati per un massimo di 15 minuti. Se sei stato tu, attendi e riprova.',
      warning: 'Se non sei stato tu, probabilmente qualcuno conosce la tua password. Quando il blocco termina, reimpostala e avvisa il tuo amministratore.',
    },
  },
  es: {
    'password-changed': {
      subject: 'Se ha cambiado tu contraseña de Beech CMS',
      title: 'Se ha cambiado tu contraseña',
      body: 'La contraseña de tu cuenta de Beech CMS se ha cambiado desde los ajustes y se han cerrado tus otras sesiones. Si has sido tú, no tienes que hacer nada.',
      warning: 'Si no has sido tú, restablece tu contraseña ahora y avisa a tu administrador.',
    },
    'password-reset': {
      subject: 'Se ha restablecido tu contraseña de Beech CMS',
      title: 'Se ha restablecido tu contraseña',
      body: 'La contraseña de tu cuenta de Beech CMS se ha restablecido con el enlace enviado a esta dirección y se han cerrado todas tus sesiones. Si has sido tú, no tienes que hacer nada.',
      warning: 'Si no has sido tú, es posible que alguien pueda leer tu correo. Protege primero tu buzón, después restablece tu contraseña y avisa a tu administrador.',
    },
    'email-change-requested': {
      subject: 'Se ha pedido cambiar el correo de tu cuenta de Beech CMS',
      title: 'Se ha pedido un cambio de correo',
      body: 'Se ha enviado un enlace de confirmación a una nueva dirección para tu cuenta de Beech CMS. Hasta que se use, sigues iniciando sesión con esta dirección. Si has sido tú, no tienes que hacer nada.',
      warning: 'Si no has sido tú, restablece tu contraseña ahora: así también se cancela la solicitud. Después avisa a tu administrador: quien lo ha pedido conoce tu contraseña.',
    },
    'email-changed': {
      subject: 'Se ha cambiado el correo de tu cuenta de Beech CMS',
      title: 'Se ha cambiado tu correo',
      body: 'Tu cuenta de Beech CMS ahora usa otra dirección de correo y se han cerrado tus otras sesiones. Esta dirección ya no sirve para iniciar sesión ni para restablecer la contraseña. Si has sido tú, no tienes que hacer nada.',
      warning: 'Si no has sido tú, avisa de inmediato a tu administrador: solo esa persona puede devolverte el acceso a la cuenta.',
    },
    'mfa-enabled': {
      subject: 'La autenticación de dos factores está activada en tu cuenta de Beech CMS',
      title: 'La autenticación de dos factores está activada',
      body: 'Para iniciar sesión en tu cuenta de Beech CMS ahora también se pide un código de una aplicación de autenticación. Si has sido tú, no tienes que hacer nada.',
      warning: 'Si no has sido tú, avisa de inmediato a tu administrador: quien la ha activado conoce tu contraseña.',
    },
    'mfa-disabled': {
      subject: 'La autenticación de dos factores está desactivada en tu cuenta de Beech CMS',
      title: 'La autenticación de dos factores está desactivada',
      body: 'Tu cuenta de Beech CMS ahora solo está protegida por la contraseña. Si has sido tú, no tienes que hacer nada.',
      warning: 'Si no has sido tú, restablece tu contraseña ahora y avisa a tu administrador: quien la ha desactivado conoce tu contraseña.',
    },
    'password-locked': {
      subject: 'Demasiadas contraseñas incorrectas en tu cuenta de Beech CMS',
      title: 'Demasiadas contraseñas incorrectas',
      body: 'Se ha introducido una contraseña incorrecta demasiadas veces en tu cuenta de Beech CMS, así que la comprobación de la contraseña está bloqueada durante un máximo de 15 minutos. Si has sido tú, espera o restablece tu contraseña: así el bloqueo termina al instante.',
      warning: 'Si no has sido tú, alguien está intentando adivinar tu contraseña. Si la usas en otros sitios o es fácil de adivinar, cámbiala.',
    },
    'code-locked': {
      subject: 'Demasiados códigos de dos factores incorrectos en tu cuenta de Beech CMS',
      title: 'Demasiados códigos de dos factores incorrectos',
      body: 'Se ha introducido un código de dos factores incorrecto demasiadas veces en tu cuenta de Beech CMS, así que los códigos están bloqueados durante un máximo de 15 minutos. Si has sido tú, espera e inténtalo de nuevo.',
      warning: 'Si no has sido tú, es probable que alguien conozca tu contraseña. Cuando termine el bloqueo, restablécela y avisa a tu administrador.',
    },
  },
  de: {
    'password-changed': {
      subject: 'Ihr Beech CMS-Passwort wurde geändert',
      title: 'Ihr Passwort wurde geändert',
      body: 'Das Passwort Ihres Beech CMS-Kontos wurde in den Einstellungen geändert, und Ihre anderen Sitzungen wurden abgemeldet. Wenn Sie das waren, müssen Sie nichts tun.',
      warning: 'Wenn Sie das nicht waren, setzen Sie Ihr Passwort jetzt zurück und informieren Sie Ihren Administrator.',
    },
    'password-reset': {
      subject: 'Ihr Beech CMS-Passwort wurde zurückgesetzt',
      title: 'Ihr Passwort wurde zurückgesetzt',
      body: 'Das Passwort Ihres Beech CMS-Kontos wurde über den an diese Adresse gesendeten Link zurückgesetzt, und alle Ihre Sitzungen wurden abgemeldet. Wenn Sie das waren, müssen Sie nichts tun.',
      warning: 'Wenn Sie das nicht waren, kann möglicherweise jemand Ihre E-Mails lesen. Sichern Sie zuerst Ihr Postfach, setzen Sie dann Ihr Passwort zurück und informieren Sie Ihren Administrator.',
    },
    'email-change-requested': {
      subject: 'Für Ihr Beech CMS-Konto wurde eine neue E-Mail-Adresse angefordert',
      title: 'Eine neue E-Mail-Adresse wurde angefordert',
      body: 'Für Ihr Beech CMS-Konto wurde ein Bestätigungslink an eine neue Adresse gesendet. Bis er verwendet wird, melden Sie sich weiterhin mit dieser Adresse an. Wenn Sie das waren, müssen Sie nichts tun.',
      warning: 'Wenn Sie das nicht waren, setzen Sie Ihr Passwort jetzt zurück: Damit wird auch die Anfrage abgebrochen. Informieren Sie danach Ihren Administrator: Wer die Anfrage gestellt hat, kennt Ihr Passwort.',
    },
    'email-changed': {
      subject: 'Die E-Mail-Adresse Ihres Beech CMS-Kontos wurde geändert',
      title: 'Ihre E-Mail-Adresse wurde geändert',
      body: 'Ihr Beech CMS-Konto verwendet jetzt eine andere E-Mail-Adresse, und Ihre anderen Sitzungen wurden abgemeldet. Mit dieser Adresse können Sie sich nicht mehr anmelden und das Passwort nicht mehr zurücksetzen. Wenn Sie das waren, müssen Sie nichts tun.',
      warning: 'Wenn Sie das nicht waren, informieren Sie sofort Ihren Administrator: Nur dort kann Ihr Zugang zum Konto wiederhergestellt werden.',
    },
    'mfa-enabled': {
      subject: 'Die Zwei-Faktor-Authentifizierung ist für Ihr Beech CMS-Konto eingeschaltet',
      title: 'Die Zwei-Faktor-Authentifizierung ist eingeschaltet',
      body: 'Bei der Anmeldung an Ihrem Beech CMS-Konto wird jetzt auch ein Code aus einer Authentifizierungs-App verlangt. Wenn Sie das waren, müssen Sie nichts tun.',
      warning: 'Wenn Sie das nicht waren, informieren Sie sofort Ihren Administrator: Wer sie eingeschaltet hat, kennt Ihr Passwort.',
    },
    'mfa-disabled': {
      subject: 'Die Zwei-Faktor-Authentifizierung ist für Ihr Beech CMS-Konto ausgeschaltet',
      title: 'Die Zwei-Faktor-Authentifizierung ist ausgeschaltet',
      body: 'Ihr Beech CMS-Konto ist jetzt nur noch durch das Passwort geschützt. Wenn Sie das waren, müssen Sie nichts tun.',
      warning: 'Wenn Sie das nicht waren, setzen Sie Ihr Passwort jetzt zurück und informieren Sie Ihren Administrator: Wer sie ausgeschaltet hat, kennt Ihr Passwort.',
    },
    'password-locked': {
      subject: 'Zu viele falsche Passwörter für Ihr Beech CMS-Konto',
      title: 'Zu viele falsche Passwörter',
      body: 'Für Ihr Beech CMS-Konto wurde zu oft ein falsches Passwort eingegeben. Die Passwortprüfung ist deshalb für höchstens 15 Minuten gesperrt. Wenn Sie das waren, warten Sie oder setzen Sie Ihr Passwort zurück: Damit endet die Sperre sofort.',
      warning: 'Wenn Sie das nicht waren, versucht jemand, Ihr Passwort zu erraten. Ändern Sie es, wenn Sie es auch anderswo verwenden oder es leicht zu erraten ist.',
    },
    'code-locked': {
      subject: 'Zu viele falsche Zwei-Faktor-Codes für Ihr Beech CMS-Konto',
      title: 'Zu viele falsche Zwei-Faktor-Codes',
      body: 'Für Ihr Beech CMS-Konto wurde zu oft ein falscher Zwei-Faktor-Code eingegeben. Codes sind deshalb für höchstens 15 Minuten gesperrt. Wenn Sie das waren, warten Sie und versuchen Sie es erneut.',
      warning: 'Wenn Sie das nicht waren, kennt wahrscheinlich jemand Ihr Passwort. Setzen Sie es nach dem Ende der Sperre zurück und informieren Sie Ihren Administrator.',
    },
  },
  fr: {
    'password-changed': {
      subject: 'Votre mot de passe Beech CMS a été modifié',
      title: 'Votre mot de passe a été modifié',
      body: "Le mot de passe de votre compte Beech CMS a été modifié depuis les paramètres et vos autres sessions ont été déconnectées. Si c'est vous, vous n'avez rien à faire.",
      warning: "Si ce n'est pas vous, réinitialisez votre mot de passe maintenant et prévenez votre administrateur.",
    },
    'password-reset': {
      subject: 'Votre mot de passe Beech CMS a été réinitialisé',
      title: 'Votre mot de passe a été réinitialisé',
      body: "Le mot de passe de votre compte Beech CMS a été réinitialisé avec le lien envoyé à cette adresse et toutes vos sessions ont été déconnectées. Si c'est vous, vous n'avez rien à faire.",
      warning: "Si ce n'est pas vous, quelqu'un peut peut-être lire vos e-mails. Sécurisez d'abord votre messagerie, puis réinitialisez votre mot de passe et prévenez votre administrateur.",
    },
    'email-change-requested': {
      subject: "Un changement d'adresse e-mail a été demandé pour votre compte Beech CMS",
      title: "Un changement d'adresse e-mail a été demandé",
      body: "Un lien de confirmation a été envoyé à une nouvelle adresse pour votre compte Beech CMS. Tant qu'il n'est pas utilisé, vous vous connectez toujours avec cette adresse. Si c'est vous, vous n'avez rien à faire.",
      warning: "Si ce n'est pas vous, réinitialisez votre mot de passe maintenant : cela annule aussi la demande. Prévenez ensuite votre administrateur : la personne qui a fait la demande connaît votre mot de passe.",
    },
    'email-changed': {
      subject: "L'adresse e-mail de votre compte Beech CMS a été modifiée",
      title: 'Votre adresse e-mail a été modifiée',
      body: "Votre compte Beech CMS utilise désormais une autre adresse e-mail et vos autres sessions ont été déconnectées. Cette adresse ne permet plus de se connecter ni de réinitialiser le mot de passe. Si c'est vous, vous n'avez rien à faire.",
      warning: "Si ce n'est pas vous, prévenez immédiatement votre administrateur : lui seul peut vous rendre l'accès au compte.",
    },
    'mfa-enabled': {
      subject: "L'authentification à deux facteurs est activée sur votre compte Beech CMS",
      title: "L'authentification à deux facteurs est activée",
      body: "La connexion à votre compte Beech CMS demande désormais aussi un code d'une application d'authentification. Si c'est vous, vous n'avez rien à faire.",
      warning: "Si ce n'est pas vous, prévenez immédiatement votre administrateur : la personne qui l'a activée connaît votre mot de passe.",
    },
    'mfa-disabled': {
      subject: "L'authentification à deux facteurs est désactivée sur votre compte Beech CMS",
      title: "L'authentification à deux facteurs est désactivée",
      body: "Votre compte Beech CMS n'est désormais protégé que par le mot de passe. Si c'est vous, vous n'avez rien à faire.",
      warning: "Si ce n'est pas vous, réinitialisez votre mot de passe maintenant et prévenez votre administrateur : la personne qui l'a désactivée connaît votre mot de passe.",
    },
    'password-locked': {
      subject: 'Trop de mots de passe incorrects pour votre compte Beech CMS',
      title: 'Trop de mots de passe incorrects',
      body: "Un mot de passe incorrect a été saisi trop de fois pour votre compte Beech CMS : la vérification du mot de passe est bloquée pendant 15 minutes au maximum. Si c'est vous, patientez ou réinitialisez votre mot de passe : le blocage prend alors fin immédiatement.",
      warning: "Si ce n'est pas vous, quelqu'un essaie de deviner votre mot de passe. Si vous l'utilisez ailleurs ou s'il est facile à deviner, changez-le.",
    },
    'code-locked': {
      subject: 'Trop de codes à deux facteurs incorrects pour votre compte Beech CMS',
      title: 'Trop de codes à deux facteurs incorrects',
      body: "Un code à deux facteurs incorrect a été saisi trop de fois pour votre compte Beech CMS : les codes sont bloqués pendant 15 minutes au maximum. Si c'est vous, patientez puis réessayez.",
      warning: "Si ce n'est pas vous, quelqu'un connaît probablement votre mot de passe. Une fois le blocage terminé, réinitialisez-le et prévenez votre administrateur.",
    },
  },
}

/** "1 January 2027 at 18:30 (Europe/Rome)", in the reader's language. */
function formatMoment(occurredAt: number, timezone: string, locale: EmailLocale): string {
  const format = (timeZone: string) =>
    `${new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short', timeZone }).format(occurredAt)} (${timeZone})`
  try {
    return format(timezone)
  } catch {
    return format('UTC')
  }
}

function countryName(code: string, locale: EmailLocale): string {
  try {
    return new Intl.DisplayNames(locale, { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

function formatOrigin(origin: SecurityNotice['origin'], locale: EmailLocale): string {
  return [origin.ip, origin.city, origin.country && countryName(origin.country, locale)].filter(Boolean).join(', ')
}

/**
 * Builds the email that tells an account owner about a security event. It holds no code, secret or token: the only
 * link is the public page that asks for a reset link.
 */
export function buildSecurityNoticeEmail(notice: SecurityNotice, locale: EmailLocale): { subject: string; html: string } {
  const copy = COPY[locale][notice.kind]
  const shared = SHARED[locale]
  return {
    subject: copy.subject,
    html: buildEmailShell(locale, {
      title: copy.title,
      body: copy.body,
      details: [
        { label: shared.when, value: formatMoment(notice.occurredAt, notice.timezone, locale) },
        { label: shared.from, value: formatOrigin(notice.origin, locale) },
      ],
      warning: copy.warning,
      ...(KINDS_WITHOUT_RESET.has(notice.kind) ? {} : { cta: { label: shared.resetLabel, href: notice.forgotPasswordUrl } }),
      footer: shared.footer,
    }),
  }
}
