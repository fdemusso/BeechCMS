// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Branch } from "@beechcms/core"
import { sliderRange } from "./edit/number/slider-range"

/**
 * The value a field's editor shows before anyone touches it. A checkbox and a slider have no empty state: they already
 * show `false` and the minimum, so a form that starts them at `null` would write something else than what is on screen.
 */
export function untouchedValue(branch: Branch): unknown {
  if (branch.type === "boolean") return false
  if (branch.type === "number" && branch.numberOptions?.control === "slider") return sliderRange(branch.numberOptions).min
  if (branch.type === "relation" && branch.multiple) return []
  if (branch.type !== "group") return null

  const shown = (branch.fields ?? [])
    .map((sub) => [sub.alias, untouchedValue(sub)] as const)
    .filter(([, value]) => value !== null)
  return shown.length > 0 ? Object.fromEntries(shown) : null
}
