// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { resolveEmailLocale } from './email.types'

describe('resolveEmailLocale', () => {
  it.each(['en', 'it', 'es', 'de', 'fr'])('keeps %s, which has templates', (locale) => {
    expect(resolveEmailLocale(locale)).toBe(locale)
  })

  it('takes the first candidate with a template and skips the unusable ones before it', () => {
    expect(resolveEmailLocale(null, 'pt-BR', 'de-AT', 'it')).toBe('de')
  })

  it('falls back to en when no candidate has a template', () => {
    expect(resolveEmailLocale(undefined, 42, 'xx')).toBe('en')
  })
})
