// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { z } from 'zod'
import { MAX_WIDGET_FILTERS, parseRelativeDay, widgetFilterKind, widgetFilterSchema } from '@beechcms/core'
import type { ResolvedWidgetFilter, Seed, WidgetFilter } from '@beechcms/core'
import { formatDateExpression, startOfDayMs, type DateExpressionClock } from '../../shared/template-grammar/date-expressions'

const filterListSchema = z.array(widgetFilterSchema).max(MAX_WIDGET_FILTERS)

export type ParsedWidgetFilters = { ok: true; filters: WidgetFilter[] } | { ok: false; detail: string }

/** Reads the shape of the `filters` query parameter; the meaning is checked by `checkWidgetFilter`. */
export function parseWidgetFilters(raw: string | undefined): ParsedWidgetFilters {
  if (!raw) return { ok: true, filters: [] }

  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { ok: false, detail: 'Invalid filters JSON' }
  }

  const parsed = filterListSchema.safeParse(json)
  if (parsed.success) return { ok: true, filters: parsed.data }

  const [issue] = parsed.error.issues
  const [index, ...path] = issue.path
  const subject = typeof index === 'number' ? `filter ${index + 1}${path.length ? `, ${path.join('.')}` : ''}: ` : ''
  return { ok: false, detail: `Invalid filters: ${subject}${issue.message}` }
}

const toSeconds = (milliseconds: number) => Math.floor(milliseconds / 1000)

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/** A day-only column holds midnight UTC; an instant column is read on the days of the site time zone. */
function dayRange(day: string, kind: 'day' | 'instant', timeZone: string) {
  const zone = kind === 'day' ? 'UTC' : timeZone
  // Both ends come from the zone: around a clock change a day lasts 23 or 25 hours.
  return { start: toSeconds(startOfDayMs(day, zone)), end: toSeconds(startOfDayMs(nextDay(day), zone)) }
}

/** Turns checked filters into operands SQL can bind: no expression and no time zone is left. */
export function resolveWidgetFilters(
  filters: readonly WidgetFilter[],
  seed: Seed,
  clock: DateExpressionClock,
): ResolvedWidgetFilter[] {
  return filters.map(({ column, op, compare }): ResolvedWidgetFilter => {
    if (op === 'is_empty' || op === 'is_not_empty') return { column, op }
    if (!compare) throw new TypeError(`Invalid filter: '${op}' on '${column}' compares with nothing`)

    const kind = widgetFilterKind(seed, column)
    const isDate = kind === 'day' || kind === 'instant'

    if (compare.kind === 'field') {
      if (op === 'contains') throw new TypeError(`Invalid filter: 'contains' on '${column}' cannot compare fields`)
      return { column, op, otherColumn: compare.column }
    }

    if (!isDate) {
      if (compare.kind === 'date') throw new TypeError(`Invalid filter: '${column}' is not a date`)
      return { column, op, value: compare.value }
    }

    let day: string
    if (compare.kind === 'date') {
      const offsetDays = parseRelativeDay(compare.expression)
      if (offsetDays === null) throw new TypeError(`Invalid filter: '${compare.expression}' is not a relative day`)
      day = formatDateExpression({ token: 'today', offsetDays }, 'date', clock)
    } else {
      day = String(compare.value)
    }

    if (op === 'contains') throw new TypeError(`Invalid filter: 'contains' on the date '${column}'`)
    return { column, op, range: dayRange(day, kind, clock.timeZone) }
  })
}
