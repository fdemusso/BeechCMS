// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isLocalizedBranch, REPEATER_ROW_ID_KEY, type Branch, type LocaleConfig } from "@beechcms/core"
import { isBlankEditorValue, localeValue, parseJsonText } from "@/lib/localized-value"

/**
 * @module entry-editor/lib/localized-composites
 * The save patch of groups and repeaters with localized sub-fields. Pure: no React, no I/O.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** The languages of one localized sub-field that differ from the opened value; a cleared one is `null`. */
function changedLanguages(sub: Branch, value: unknown, opened: unknown, config: LocaleConfig): Record<string, unknown> {
  const changed: Record<string, unknown> = {}
  for (const locale of config.locales) {
    const current = localeValue(sub, value, locale, config)
    const before = localeValue(sub, opened, locale, config)
    if (isBlankEditorValue(sub, current)) {
      if (!isBlankEditorValue(sub, before)) changed[locale] = null
      continue
    }
    const parsed = parseJsonText(sub, current)
    const isUnchanged = !isBlankEditorValue(sub, before)
      && JSON.stringify(parseJsonText(sub, before)) === JSON.stringify(parsed)
    if (!isUnchanged) changed[locale] = parsed
  }
  return changed
}

/** One group value or repeater row, with each localized sub-field reduced to its changed languages. */
function patchRecord(fields: readonly Branch[], value: unknown, opened: unknown, config: LocaleConfig): unknown {
  if (!isRecord(value)) return value
  const patch = { ...value }
  for (const sub of fields.filter(isLocalizedBranch)) {
    if (!Object.hasOwn(patch, sub.alias)) continue
    const openedValue = isRecord(opened) ? opened[sub.alias] : undefined
    const changed = changedLanguages(sub, value[sub.alias], openedValue, config)
    if (Object.keys(changed).length > 0) patch[sub.alias] = changed
    else delete patch[sub.alias]
  }
  return patch
}

/**
 * The save value of a group or repeater with localized sub-fields: non-localized sub-fields as they are, localized
 * ones reduced to the languages that differ from `opened`.
 */
export function buildCompositePatch(branch: Branch, value: unknown, opened: unknown, config: LocaleConfig): unknown {
  const fields = branch.fields ?? []
  if (branch.type === "group") return patchRecord(fields, value, opened, config)
  if (!Array.isArray(value)) return value
  // Rows pair by `_id`, never by position: they may have moved since the entry was opened.
  const openedRows = new Map<unknown, Record<string, unknown>>()
  for (const row of Array.isArray(opened) ? opened : []) {
    if (isRecord(row) && typeof row[REPEATER_ROW_ID_KEY] === "string") openedRows.set(row[REPEATER_ROW_ID_KEY], row)
  }
  return value.map((row: unknown) =>
    patchRecord(fields, row, isRecord(row) ? openedRows.get(row[REPEATER_ROW_ID_KEY]) : undefined, config))
}
