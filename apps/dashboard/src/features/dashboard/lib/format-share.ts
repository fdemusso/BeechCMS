// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { formatDecimal } from "@/lib/locale"

/** "41%" from 41. A share under 1 keeps one decimal, so that a small slice does not read as 0%. */
export function formatShare(percent: number): string {
  return formatDecimal(percent / 100, { style: "percent", maximumFractionDigits: percent < 1 ? 1 : 0 })
}

/** The number in the middle of the ring, which has room for about five characters. */
export function formatCenterValue(value: number): string {
  return value < 10_000 ? formatDecimal(value) : formatDecimal(value, { notation: "compact", maximumFractionDigits: 1 })
}
