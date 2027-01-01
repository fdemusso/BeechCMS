// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { ACCOUNT_LANGUAGES } from '@beechcms/core'
import { buildEmailChangeEmail } from './email-change'

const CONFIRM_URL = 'https://cms.test/admin/confirm-email?token=abc123'

describe('buildEmailChangeEmail', () => {
  it.each(ACCOUNT_LANGUAGES)('in %s, links only to the confirmation page and marks the document language', (locale) => {
    const email = buildEmailChangeEmail(CONFIRM_URL, 3600, locale)

    expect(email.subject).toContain('Beech CMS')
    expect(email.html).toContain(`<html lang="${locale}">`)
    expect(email.html.match(/href="[^"]*"/g)).toEqual([`href="${CONFIRM_URL}"`])
  })

  it.each([
    [3600, 'en', 'expires in 1 hour.'],
    [7200, 'de', 'läuft in 2 Stunden ab.'],
    [1800, 'it', 'scade tra 30 minuti.'],
  ] as const)('a lifetime of %i seconds in %s reads "%s"', (lifetimeSeconds, locale, sentence) => {
    const email = buildEmailChangeEmail(CONFIRM_URL, lifetimeSeconds, locale)

    expect(email.html).toContain(sentence)
  })
})
