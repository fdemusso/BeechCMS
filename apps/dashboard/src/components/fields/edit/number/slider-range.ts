// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { NumberFieldOptions } from "@beechcms/core"

/** A slider needs finite bounds: an unset one falls back to 0 and 100. */
export function sliderRange(options: NumberFieldOptions | undefined): { min: number; max: number } {
  return { min: options?.min ?? 0, max: options?.max ?? 100 }
}
