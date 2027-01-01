// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { TimeseriesPoint } from "@beechcms/core"

/** Fills missing daily buckets with zero so line/area trends don't lie about gaps. */
export function zeroFillDaily(points: TimeseriesPoint[]): TimeseriesPoint[] {
  if (points.length < 2) return points

  const byLabel = new Map(points.map((point) => [point.label, point.value]))
  const start = new Date(`${points[0].label}T00:00:00Z`)
  const end = new Date(`${points[points.length - 1].label}T00:00:00Z`)

  const filled: TimeseriesPoint[] = []
  for (const cursor = start; cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const label = cursor.toISOString().slice(0, 10)
    filled.push({ label, value: byLabel.get(label) ?? 0 })
  }
  return filled
}
