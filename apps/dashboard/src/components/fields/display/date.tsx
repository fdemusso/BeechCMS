// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { formatDay, toDate } from "@/lib/locale"
import type { FieldDisplayProps } from "../types"

/**
 * Formats a date value (string or unix epoch timestamp) in the dashboard language (e.g. "Aug 7, 2026").
 * Falls back to the raw stringified value if the date can't be parsed.
 */
export function DateDisplay({ value }: FieldDisplayProps) {
  useTranslation() // renders again when the language changes
  if (value == null || value === "") {
    return <div className="text-muted-foreground">-</div>
  }
  try {
    const date = toDate(value)
    if (Number.isNaN(date.getTime())) {
      return <div>{String(value)}</div>
    }
    return <div>{formatDay(date)}</div>
  } catch {
    return <div>{String(value)}</div>
  }
}
