// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isLocalizedBranch, MASK_PLACEHOLDER, type Branch } from "@beechcms/core"

/** A placeholder the user deleted characters from is still the placeholder. */
const ONLY_BULLETS = /^•+$/

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)
}

/** True while `value` is still what the form opened with: the placeholder, or the blank a masked non-text value reads as. */
function isUntouched(value: unknown, opened: unknown): boolean {
  if (isBlank(opened) && isBlank(value)) return true
  if (opened === MASK_PLACEHOLDER && typeof value === "string") return ONLY_BULLETS.test(value)
  return JSON.stringify(value) === JSON.stringify(opened)
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/**
 * Removes from an update or draft payload every `masked` field the user did not change. The form holds what the
 * API answered for those fields, not their value, so sending it back would replace the stored one.
 */
export function omitUntouchedMaskedFields(
  payload: Record<string, unknown>,
  branches: readonly Branch[],
  formData: Record<string, unknown>,
  openedValues: Record<string, unknown>,
): Record<string, unknown> {
  const result = { ...payload }
  for (const branch of branches) {
    const { alias } = branch
    if (branch.policies?.visibility !== "masked" || !Object.hasOwn(result, alias)) continue
    if (isUntouched(formData[alias], openedValues[alias])) {
      delete result[alias]
    } else if (isLocalizedBranch(branch)) {
      // The patch can still name a language whose text the user put back.
      const opened = asRecord(openedValues[alias])
      const changed = Object.entries(asRecord(result[alias])).filter(([locale, value]) => !isUntouched(value, opened[locale]))
      if (changed.length > 0) result[alias] = Object.fromEntries(changed)
      else delete result[alias]
    }
  }
  return result
}
