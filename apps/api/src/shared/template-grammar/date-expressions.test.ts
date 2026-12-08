// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import {
  containsDateExpression,
  formatDateExpression,
  parseDateExpressionKey,
  scanTemplateText,
  type DateExpressionClock,
} from './date-expressions'

// 2026-03-28 23:30 UTC is 00:30 on 2026-03-29 in Europe/Rome, hours before the 2026 EU DST switch.
const NIGHT_BEFORE_DST_SWITCH_MS = Date.UTC(2026, 2, 28, 23, 30)
const ROME: DateExpressionClock = { nowMs: NIGHT_BEFORE_DST_SWITCH_MS, timeZone: 'Europe/Rome' }
const UTC: DateExpressionClock = { nowMs: NIGHT_BEFORE_DST_SWITCH_MS, timeZone: 'UTC' }

describe('parseDateExpressionKey', () => {
  it('reads today, now and signed day offsets into their keys', () => {
    const keys = ['today', 'now', 'today+7', 'today - 3', 'today+0'].map(parseDateExpressionKey)

    expect(keys).toEqual([
      { token: 'today', offsetDays: 0 },
      { token: 'now' },
      { token: 'today', offsetDays: 7 },
      { token: 'today', offsetDays: -3 },
      { token: 'today', offsetDays: 0 },
    ])
  })

  it('returns null for every key that is not a date expression', () => {
    const keys = ['now+1', 'Today', 'today+1.5', 'today+10000', 'title', 'posts:lastone:title']

    expect(keys.map(parseDateExpressionKey)).toEqual(keys.map(() => null))
  })
})

describe('scanTemplateText', () => {
  it('splits text around an expression into literal, expression and literal', () => {
    const scan = scanTemplateText('Report {{today}} end')

    expect(scan).toEqual({
      ok: true,
      segments: [
        { kind: 'literal', text: 'Report ' },
        { kind: 'expression', key: { token: 'today', offsetDays: 0 }, source: '{{today}}' },
        { kind: 'literal', text: ' end' },
      ],
    })
  })

  it('reads an escaped opener as a literal and leaves other backslashes alone', () => {
    const escaped = scanTemplateText('\\{{today}}')
    const plainBackslash = scanTemplateText('a\\b')

    expect(escaped).toEqual({ ok: true, segments: [{ kind: 'literal', text: '{{today}}' }] })
    expect(plainBackslash).toEqual({ ok: true, segments: [{ kind: 'literal', text: 'a\\b' }] })
  })

  it('fails an unclosed placeholder with the rest of the text as source', () => {
    const scan = scanTemplateText('Report {{today')

    expect(scan).toEqual({ ok: false, source: '{{today' })
  })

  it('fails a placeholder whose key is not a date expression', () => {
    const scan = scanTemplateText('{{title}}')

    expect(scan).toEqual({ ok: false, source: '{{title}}' })
  })

  it('fails an empty placeholder', () => {
    const scan = scanTemplateText('{{}}')

    expect(scan).toEqual({ ok: false, source: '{{}}' })
  })

  it('keeps text without an opener as one literal, a lone closer included', () => {
    const scan = scanTemplateText('plain }} text')

    expect(scan).toEqual({ ok: true, segments: [{ kind: 'literal', text: 'plain }} text' }] })
  })
})

describe('containsDateExpression', () => {
  it('is true when a date expression sits anywhere in the text', () => {
    expect(containsDateExpression('{"due":"{{ today+1 }}"}')).toBe(true)
  })

  it('is false for other keys and for text without placeholders', () => {
    expect(containsDateExpression('{{title}}')).toBe(false)
    expect(containsDateExpression('no placeholders')).toBe(false)
  })

  it('is true for an escaped expression', () => {
    // Escapes are honoured only by the text-field scanner. Non-text fields never resolve,
    // so even an escaped token is refused there.
    expect(containsDateExpression('\\{{today}}')).toBe(true)
  })
})

describe('formatDateExpression', () => {
  it('formats today in the site timezone rather than UTC', () => {
    const key = { token: 'today', offsetDays: 0 } as const

    expect(formatDateExpression(key, 'date', ROME)).toBe('2026-03-29')
    expect(formatDateExpression(key, 'date', UTC)).toBe('2026-03-28')
  })

  it('applies negative and year-crossing offsets as calendar days', () => {
    const lastYearEnd: DateExpressionClock = { nowMs: Date.UTC(2026, 11, 31, 12), timeZone: 'UTC' }

    expect(formatDateExpression({ token: 'today', offsetDays: -29 }, 'date', ROME)).toBe('2026-02-28')
    expect(formatDateExpression({ token: 'today', offsetDays: 1 }, 'date', lastYearEnd)).toBe('2027-01-01')
  })

  it('does not shift a one-day offset across the DST night', () => {
    const daytimeBeforeSwitch: DateExpressionClock = { nowMs: Date.UTC(2026, 2, 28, 12), timeZone: 'Europe/Rome' }

    const tomorrow = formatDateExpression({ token: 'today', offsetDays: 1 }, 'date', daytimeBeforeSwitch)

    expect(tomorrow).toBe('2026-03-29')
  })

  it('formats now as a UTC instant without milliseconds', () => {
    const withMilliseconds: DateExpressionClock = { nowMs: NIGHT_BEFORE_DST_SWITCH_MS + 456, timeZone: 'Europe/Rome' }

    const instant = formatDateExpression({ token: 'now' }, 'instant', withMilliseconds)

    expect(instant).toBe('2026-03-28T23:30:00Z')
  })

  it('formats now at date precision exactly like today', () => {
    const asDate = formatDateExpression({ token: 'now' }, 'date', ROME)

    expect(asDate).toBe(formatDateExpression({ token: 'today', offsetDays: 0 }, 'date', ROME))
  })

  it('formats in UTC when the zone is unknown', () => {
    const unknownZone: DateExpressionClock = { nowMs: NIGHT_BEFORE_DST_SWITCH_MS, timeZone: 'Mars/Base' }

    const today = formatDateExpression({ token: 'today', offsetDays: 0 }, 'date', unknownZone)

    expect(today).toBe('2026-03-28')
  })
})
