// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/** Languages a user can choose for the Dashboard, and the ones transactional emails are written in. */
export const ACCOUNT_LANGUAGES = ['en', 'it', 'es', 'de', 'fr'] as const

export type AccountLanguage = (typeof ACCOUNT_LANGUAGES)[number]

/**
 * Reduces an unverified language tag to a supported language: `it-IT` and `de_AT` become their base language.
 * Returns null for a language outside `ACCOUNT_LANGUAGES` and for any non-string.
 */
export function parseAccountLanguage(raw: unknown): AccountLanguage | null {
  if (typeof raw !== 'string') return null
  const base = raw.trim().toLowerCase().split(/[-_]/)[0]
  return ACCOUNT_LANGUAGES.find((language) => language === base) ?? null
}
