// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { cn } from "@/lib/utils"
import type { DonutSlice } from "../../../lib/donut-slices"

interface ShareBarProps {
  slices: DonutSlice[]
  highlighted: string | null
  onHighlight: (key: string | null) => void
}

/** The ring unrolled in one bar, after the PercentageBarChart of Frappe UI (MIT). The legend is the way in for the keyboard. */
export function ShareBar({ slices, highlighted, onHighlight }: ShareBarProps) {
  return (
    <div aria-hidden="true" className="flex h-3 w-full gap-0.5" onMouseLeave={() => onHighlight(null)}>
      {slices.map((slice) => (
        <div
          key={slice.key}
          data-slot="share"
          className={cn(
            "h-full min-w-1 basis-0 rounded-sm transition-opacity",
            highlighted !== null && highlighted !== slice.key && "opacity-30",
          )}
          style={{ flexGrow: slice.value, backgroundColor: slice.color }}
          onMouseEnter={() => onHighlight(slice.key)}
        />
      ))}
    </div>
  )
}
