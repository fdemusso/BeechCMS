// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  asLocaleDictionary,
  isGroupValueEmpty,
  isRichtextEnvelopeV1,
  type Branch,
  type LocaleConfig,
} from "@beechcms/core"

/**
 * @module lib/localized-value
 * Reads and writes one locale of one localized value (a locale dictionary, or a legacy plain value) through core
 * `asLocaleDictionary`. Shared by the Entry Editor and the composite field editors. Pure: no React, no I/O.
 */

/** How one localized field looks in the active locale. */
export interface LocalizedFieldState {
  /** The active locale is blank but another stored locale is not: readers of this locale get a fallback. */
  readonly isMissing: boolean
  /** The default locale, when "Copy from default" applies (missing, not the default, default has a value); else `null`. */
  readonly copyFromLocale: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** The stored value as a dictionary (legacy value → default locale, blank → `{}`), via core `asLocaleDictionary`. */
export function dictionaryOf(branch: Branch, stored: unknown, config: LocaleConfig): Record<string, unknown> {
  const dictionary = asLocaleDictionary(branch, stored, config)
  return isRecord(dictionary) ? dictionary : {}
}

/** The json code editor emits text: parse it for the payload. Blank text is `null`; invalid text is returned as-is. */
export function parseJsonText(branch: Pick<Branch, "type">, value: unknown): unknown {
  if (branch.type !== "json" || typeof value !== "string") return value
  if (!value.trim()) return null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

/** True for a TipTap doc (or v1 envelope) made only of paragraphs without content: the editor's empty state. */
function isBlankRichtextDoc(value: unknown): boolean {
  const doc = isRichtextEnvelopeV1(value) ? value.doc : value
  if (!isRecord(doc) || doc.type !== "doc") return false
  const nodes = Array.isArray(doc.content) ? doc.content : []
  return nodes.every((node) => isRecord(node) && node.type === "paragraph"
    && !(Array.isArray(node.content) && node.content.length > 0))
}

/**
 * True for the values the editor itself produces for an empty field: `null` / `undefined`, blank text, `{}` or blank
 * JSON text (json), a doc of empty paragraphs (richtext), and a group whose sub-fields are all empty. Deliberately
 * structural: a doc holding only an image is content, so a translation is never cleared because it has no text.
 */
export function isBlankEditorValue(branch: Pick<Branch, "type" | "fields">, value: unknown): boolean {
  const parsed = parseJsonText(branch, value)
  if (parsed === null || parsed === undefined) return true
  if (typeof parsed === "string") return parsed.trim() === ""
  if (branch.type === "richtext") return isBlankRichtextDoc(parsed)
  if (branch.type === "json") return isRecord(parsed) && Object.keys(parsed).length === 0
  if (branch.type === "group") return isRecord(parsed) && isGroupValueEmpty(parsed, branch.fields ?? [])
  return false
}

/** The value of `locale` in a localized branch's stored value; a legacy value reads as the default locale. */
export function localeValue(branch: Branch, stored: unknown, locale: string, config: LocaleConfig): unknown {
  return dictionaryOf(branch, stored, config)[locale]
}

/** Writes `value` under `locale`, keeping every other stored locale, including unregistered ones (brief §2). */
export function withLocaleValue(
  branch: Branch,
  stored: unknown,
  locale: string,
  value: unknown,
  config: LocaleConfig,
): Record<string, unknown> {
  return { ...dictionaryOf(branch, stored, config), [locale]: value }
}

/** Fallback indicator state of one localized value in `locale` (see {@link LocalizedFieldState}). */
export function localizedFieldState(
  branch: Branch,
  stored: unknown,
  locale: string,
  config: LocaleConfig,
): LocalizedFieldState {
  const dictionary = dictionaryOf(branch, stored, config)
  const hasValue = (code: string) => !isBlankEditorValue(branch, dictionary[code])
  const isMissing = !hasValue(locale) && Object.keys(dictionary).some(hasValue)
  const canCopy = isMissing && locale !== config.defaultLocale && hasValue(config.defaultLocale)
  return { isMissing, copyFromLocale: canCopy ? config.defaultLocale : null }
}
