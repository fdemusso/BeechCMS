// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Date expressions for entry template values: `{{today}}`, `{{today+N}}`, `{{today-N}}` and `{{now}}`.
 *
 * The tokens are an interpretation of the `simple` keys the shared template-key parser already yields, so
 * the parser and the automation lookups stay untouched. `\{{` is the only escape. Every function is pure
 * and never throws.
 */

import { parseTemplateKey } from './template-grammar'

/** Largest |N| in `today+N` / `today-N`. Keeps every result a four-digit year. */
export const MAX_DATE_EXPRESSION_OFFSET_DAYS = 9999

export type DateExpressionKey =
  | { token: 'today'; offsetDays: number }
  | { token: 'now' }

/** `date` → `YYYY-MM-DD`; `instant` → `YYYY-MM-DDTHH:mm:ssZ`. */
export type DateExpressionPrecision = 'date' | 'instant'

export interface DateExpressionClock {
  /** IClock.now(), unix ms. */
  nowMs: number
  /** IANA zone from site_settings.timezone; an unknown zone behaves as 'UTC'. */
  timeZone: string
}

export type TemplateTextSegment =
  | { kind: 'literal'; text: string }
  | { kind: 'expression'; key: DateExpressionKey; source: string }

export type TemplateTextScan =
  | { ok: true; segments: TemplateTextSegment[] }
  | { ok: false; source: string }

const TODAY_WITH_OFFSET = /^today(?:\s*([+-])\s*(\d{1,4}))?$/
const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g
const ESCAPED_OPENER = '\\{{'
const OPENER = '{{'
const CLOSER = '}}'

/** Reads a trimmed placeholder key as a date expression; `null` when it is anything else. */
export function parseDateExpressionKey(raw: string): DateExpressionKey | null {
  const parsed = parseTemplateKey(raw)
  if (parsed?.kind !== 'simple') return null
  if (parsed.path === 'now') return { token: 'now' }

  const match = TODAY_WITH_OFFSET.exec(parsed.path)
  if (!match) return null
  const [, sign, digits] = match
  if (!sign || !digits) return { token: 'today', offsetDays: 0 }

  const magnitude = Number(digits)
  if (magnitude > MAX_DATE_EXPRESSION_OFFSET_DAYS) return null
  return { token: 'today', offsetDays: sign === '-' ? -magnitude : magnitude }
}

/** Splits text into literals and date expressions; the first malformed placeholder fails the whole scan. */
export function scanTemplateText(text: string): TemplateTextScan {
  const segments: TemplateTextSegment[] = []
  let literal = ''
  let cursor = 0

  const flushLiteral = () => {
    if (literal) segments.push({ kind: 'literal', text: literal })
    literal = ''
  }

  while (cursor < text.length) {
    if (text.startsWith(ESCAPED_OPENER, cursor)) {
      literal += OPENER
      cursor += ESCAPED_OPENER.length
      continue
    }
    if (!text.startsWith(OPENER, cursor)) {
      literal += text[cursor]
      cursor += 1
      continue
    }

    const closerIndex = text.indexOf(CLOSER, cursor + OPENER.length)
    if (closerIndex === -1) return { ok: false, source: text.slice(cursor) }

    const source = text.slice(cursor, closerIndex + CLOSER.length)
    const rawKey = text.slice(cursor + OPENER.length, closerIndex)
    const key = /[{}]/.test(rawKey) ? null : parseDateExpressionKey(rawKey.trim())
    if (!key) return { ok: false, source }

    flushLiteral()
    segments.push({ kind: 'expression', key, source })
    cursor += source.length
  }

  flushLiteral()
  return { ok: true, segments }
}

/** True when a `{{ key }}` placeholder in the text is a date expression, escapes ignored. */
export function containsDateExpression(text: string): boolean {
  for (const match of text.matchAll(PLACEHOLDER)) {
    const rawKey = match[1]
    if (rawKey !== undefined && parseDateExpressionKey(rawKey)) return true
  }
  return false
}

interface CalendarDate {
  year: number
  month: number
  day: number
}

function calendarDateIn(nowMs: number, timeZone: string): CalendarDate {
  const read = (zone: string) =>
    new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(new Date(nowMs))

  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = read(timeZone)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    parts = read('UTC')
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((candidate) => candidate.type === type)?.value)
  return { year: part('year'), month: part('month'), day: part('day') }
}

function formatToday(offsetDays: number, clock: DateExpressionClock): string {
  const { year, month, day } = calendarDateIn(clock.nowMs, clock.timeZone)
  // UTC arithmetic on the calendar date: the offset is whole days, so DST never shifts it.
  return new Date(Date.UTC(year, month - 1, day + offsetDays)).toISOString().slice(0, 10)
}

/** Renders one expression: `today` as a site-timezone date, `now` as a UTC instant (or the date at `date` precision). */
export function formatDateExpression(
  key: DateExpressionKey,
  precision: DateExpressionPrecision,
  clock: DateExpressionClock,
): string {
  if (key.token === 'today') return formatToday(key.offsetDays, clock)
  if (precision === 'date') return formatToday(0, clock)
  return new Date(clock.nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z')
}
