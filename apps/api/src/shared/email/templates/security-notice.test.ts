// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { ACCOUNT_LANGUAGES } from '@beechcms/core'
import { buildSecurityNoticeEmail, type SecurityNotice, type SecurityNoticeKind } from './security-notice'

const FORGOT_PASSWORD_URL = 'https://cms.test/admin/forgot-password'
const KINDS: SecurityNoticeKind[] = ['password-changed', 'password-reset', 'email-change-requested', 'email-changed', 'mfa-enabled', 'mfa-disabled', 'password-locked', 'code-locked']
// A reset would stop at the unknown code, or go to the new address.
const WITHOUT_RESET: SecurityNoticeKind[] = ['mfa-enabled', 'email-changed']

function noticeOf(overrides: Partial<SecurityNotice> = {}): SecurityNotice {
  return {
    kind: 'password-changed',
    occurredAt: Date.UTC(2026, 0, 1, 12, 30),
    timezone: 'Europe/Rome',
    origin: { ip: '203.0.113.7', country: 'DE', city: 'Berlin' },
    forgotPasswordUrl: FORGOT_PASSWORD_URL,
    ...overrides,
  }
}

describe('buildSecurityNoticeEmail', () => {
  it.each(ACCOUNT_LANGUAGES.flatMap((locale) => KINDS.map((kind) => [locale, kind] as const)))(
    'in %s, %s has its own subject and marks the document language',
    (locale, kind) => {
      const email = buildSecurityNoticeEmail(noticeOf({ kind }), locale)

      expect(email.subject).toContain('Beech CMS')
      expect(email.html).toContain(`<html lang="${locale}">`)
    },
  )

  it("says when in the site's timezone and where from, in the reader's language", () => {
    const email = buildSecurityNoticeEmail(noticeOf(), 'it')

    expect(email.html).toContain('1 gennaio 2026')
    expect(email.html).toContain('13:30 (Europe/Rome)')
    expect(email.html).toContain('203.0.113.7, Berlin, Germania')
  })

  it('falls back to UTC for a timezone that does not exist', () => {
    const email = buildSecurityNoticeEmail(noticeOf({ timezone: 'Nowhere/City' }), 'it')

    expect(email.html).toContain('12:30 (UTC)')
  })

  it('escapes the origin, which comes from request headers', () => {
    const email = buildSecurityNoticeEmail(noticeOf({ origin: { ip: '<img src=x>' } }), 'en')

    expect(email.html).not.toContain('<img')
    expect(email.html).toContain('&lt;img src=x&gt;')
  })

  it.each(KINDS.filter((kind) => !WITHOUT_RESET.includes(kind)))('%s links only to the page that asks for a reset link', (kind) => {
    const email = buildSecurityNoticeEmail(noticeOf({ kind }), 'en')

    expect(email.html.match(/href="[^"]*"/g)).toEqual([`href="${FORGOT_PASSWORD_URL}"`])
  })

  it.each(WITHOUT_RESET)('%s carries no link', (kind) => {
    const email = buildSecurityNoticeEmail(noticeOf({ kind }), 'en')

    expect(email.html).not.toContain('href=')
  })
})
