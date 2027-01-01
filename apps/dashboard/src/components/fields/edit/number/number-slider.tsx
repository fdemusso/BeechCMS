// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Slider } from "@/components/ui/slider"
import { Badge } from "@/components/ui/badge"
import type { FieldEditProps } from "../../types"
import { sliderRange } from "./slider-range"

/**
 * `number` field control rendered as a draggable slider with a live value
 * badge (`control: "slider"`). Unlike the other number controls, `min`/`max`
 * default to `0`/`100` when unset since a slider needs finite bounds; an
 * unset value falls back to displaying `min`, not an empty state.
 */
export function NumberSlider({ branch, value, onChange }: FieldEditProps) {
  const raw = value as number | undefined
  const opts = branch.numberOptions
  
  const { min, max } = sliderRange(opts)
  const step = opts?.step ?? 1
  
  const current = raw !== undefined && raw !== null ? raw : min

  return (
    <div className="flex items-center space-x-4 py-2">
      <Slider
        id={branch.alias}
        min={min}
        max={max}
        step={step}
        value={[current]}
        onValueChange={(vals) => onChange(vals[0])}
        className="flex-1"
        aria-label={branch.label ?? branch.alias}
      />
      <Badge variant="secondary" className="w-12 justify-center font-mono">
        {current}
      </Badge>
    </div>
  )
}
