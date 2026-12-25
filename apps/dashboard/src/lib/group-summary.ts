// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isEffectivelyEmpty, type Branch } from "@beechcms/core"

/** The first declared text sub-field of a group that holds text, as the table summary shows it; `null` when there is none. */
export function groupSummaryText(fields: readonly Branch[], value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  for (const sub of fields) {
    const text = record[sub.alias]
    if (sub.type === "text" && typeof text === "string" && !isEffectivelyEmpty(text, sub.type)) return text
  }
  return null
}
