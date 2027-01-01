// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { ACCOUNT_LANGUAGES, parseAccountLanguage } from './account-language.js'

describe('parseAccountLanguage', () => {
  it.each(ACCOUNT_LANGUAGES)('keeps the supported language %s', (language) => {
    expect(parseAccountLanguage(language)).toBe(language)
  })

  it.each([
    ['it-IT', 'it'],
    ['de_AT', 'de'],
    ['FR', 'fr'],
    [' en-GB ', 'en'],
  ])('reduces %j to its base language %s', (raw, expected) => {
    expect(parseAccountLanguage(raw)).toBe(expected)
  })

  it.each([undefined, null, 42, {}, '', 'xx', 'pt-BR', '-'])('returns null for the unusable value %j', (raw) => {
    expect(parseAccountLanguage(raw)).toBeNull()
  })
})
