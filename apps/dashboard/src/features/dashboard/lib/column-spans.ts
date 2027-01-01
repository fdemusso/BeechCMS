// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { DashboardSection } from "@beechcms/core"

/** Spans on a 12-unit grid: explicit `columnSpans`, or an equal split with
 *  the remainder distributed left-to-right. */
export function resolveColumnSpans(section: DashboardSection): number[] {
  const count = section.columns.length
  if (section.columnSpans && section.columnSpans.length === count) {
    return section.columnSpans
  }
  const base = Math.floor(12 / count)
  const remainder = 12 - base * count
  return Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0))
}
