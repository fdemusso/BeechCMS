// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * The one place the dashboard reads the language it formats in. Every number, date and sort order goes through
 * here, so they follow the language the user chose and not the browser's or a fixed one.
 *
 * These functions read the global i18next instance when called: a component that shows their result also calls
 * `useTranslation()`, so that it renders again when the language changes.
 */
import i18n from "i18next"

const LANGUAGES = new Set(["en", "it", "es", "de", "fr"])

/** The tag to format in: the chosen language with its region, English when the dashboard has no translation for it. */
export function uiLocale(language: string | undefined = i18n.language): string {
  const tag = language || "en"
  return LANGUAGES.has(tag.split("-")[0]) ? tag : "en"
}

// Building an Intl.NumberFormat is the costly part, and a table formats one number per cell.
const numberFormats = new Map<string, Intl.NumberFormat>()

export function formatDecimal(value: number, options: Intl.NumberFormatOptions = {}): string {
  const locale = uiLocale()
  const key = `${locale} ${JSON.stringify(options)}`
  let format = numberFormats.get(key)
  if (!format) {
    format = new Intl.NumberFormat(locale, options)
    numberFormats.set(key, format)
  }
  return format.format(value)
}

/** `value` with exactly `digits` fraction digits. */
export function formatFixed(value: number, digits: number): string {
  return formatDecimal(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function compareText(a: string, b: string, options?: Intl.CollatorOptions): number {
  return a.localeCompare(b, uiLocale(), options)
}

/** D1 stores timestamps as epoch seconds; anything this large is already in milliseconds. */
export function epochToMs(value: number): number {
  return value < 1e11 ? value * 1000 : value
}

/** A stored date value (ISO string, epoch seconds or milliseconds, also as text) as a `Date`, possibly invalid. */
export function toDate(value: unknown): Date {
  const numeric = typeof value === "number" || (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value)))
  return new Date(numeric ? epochToMs(Number(value)) : (value as string))
}

/** "Aug 7, 2026" in the chosen language. */
export function formatDay(date: Date): string {
  return date.toLocaleDateString(uiLocale(), { year: "numeric", month: "short", day: "numeric" })
}
