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

import { parseRelativeDay } from '@beechcms/core'
import { parseTemplateKey } from './template-grammar'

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

const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g
const ESCAPED_OPENER = '\\{{'
const OPENER = '{{'
const CLOSER = '}}'

/** Reads a trimmed placeholder key as a date expression; `null` when it is anything else. */
export function parseDateExpressionKey(raw: string): DateExpressionKey | null {
  const parsed = parseTemplateKey(raw)
  if (parsed?.kind !== 'simple') return null
  if (parsed.path === 'now') return { token: 'now' }

  // `today±N` is the grammar widget filters share, so core owns it.
  const offsetDays = parseRelativeDay(`{{${parsed.path}}}`)
  return offsetDays === null ? null : { token: 'today', offsetDays }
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

/** The wall clock of `timeZone` at `instantMs`; an unknown zone reads as UTC. */
function wallClockIn(instantMs: number, timeZone: string) {
  const read = (zone: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(new Date(instantMs))

  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = read(timeZone)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    parts = read('UTC')
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((candidate) => candidate.type === type)?.value)
  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
    hour: part('hour'),
    minute: part('minute'),
    second: part('second'),
  }
}

function calendarDateIn(nowMs: number, timeZone: string): CalendarDate {
  const { year, month, day } = wallClockIn(nowMs, timeZone)
  return { year, month, day }
}

const HALF_DAY_AND_MORE_MS = 36 * 60 * 60 * 1000

/** The first instant of the calendar day `YYYY-MM-DD` in `timeZone`, also where a clock change skips midnight. */
export function startOfDayMs(day: string, timeZone: string): number {
  const utcMidnight = Date.parse(`${day}T00:00:00Z`)
  const offsetAt = (instantMs: number) => {
    const wall = wallClockIn(instantMs, timeZone)
    return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - instantMs
  }
  // Midnight under the offset in force before and after it: one of the two is where the day begins.
  const candidates = [-HALF_DAY_AND_MORE_MS, HALF_DAY_AND_MORE_MS]
    .map((shift) => utcMidnight - offsetAt(utcMidnight + shift))
    .sort((a, b) => a - b)
  const startsThatDay = (instantMs: number) => {
    const { year, month, day: date } = calendarDateIn(instantMs, timeZone)
    return Date.UTC(year, month - 1, date) >= utcMidnight
  }
  return candidates.find(startsThatDay) ?? candidates[candidates.length - 1]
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
