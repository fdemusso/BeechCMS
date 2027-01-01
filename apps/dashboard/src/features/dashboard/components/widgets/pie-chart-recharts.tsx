// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Pie, PieChart, Sector } from "recharts"
import { ChartContainer, ChartTooltip } from "@/components/ui/chart"
import { formatDecimal } from "@/lib/locale"
import { MARK_RADIUS, type DonutSlice } from "../../lib/donut-slices"
import { formatShare } from "../../lib/format-share"

interface PieChartRechartsProps {
  slices: DonutSlice[]
  donut: boolean
  /** Only the upper half, which is drawn larger and lower to fill the space of the other one. */
  half: boolean
  highlighted: string | null
  onHighlight: (key: string | null) => void
}

/** How far the slice under the pointer grows out of the ring, in px. */
const GROWTH = 4
const GAP_DEGREES = 1.5
const FULL_RING = { cy: "50%", innerRadius: "64%", outerRadius: "90%", startAngle: 90, endAngle: -270 }
/** Starts where the text in the middle stops: a quarter of the height from the bottom. */
const HALF_RING = { cy: "75%", innerRadius: "74%", outerRadius: "100%", startAngle: 180, endAngle: 0 }
const NO_SERIES = {}

function SliceTooltip({ slice }: { slice: DonutSlice | undefined }) {
  if (!slice) return null
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border/50 bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
      <span className="max-w-40 truncate text-muted-foreground">{slice.label}</span>
      <span className="font-medium tabular-nums">{formatDecimal(slice.value)}</span>
      <span className="text-muted-foreground tabular-nums">{formatShare(slice.percent)}</span>
    </div>
  )
}

/**
 * Recharts rendering split out so it can be `React.lazy`-loaded. The ring's proportions follow the DonutChart of
 * Frappe UI (MIT). The legend is the way in for the keyboard, so the drawing itself takes no focus.
 */
export default function PieChartRecharts({ slices, donut, half, highlighted, onHighlight }: PieChartRechartsProps) {
  const ring = half ? HALF_RING : FULL_RING
  return (
    <ChartContainer config={NO_SERIES} className="absolute inset-0 aspect-auto">
      <PieChart accessibilityLayer={false}>
        {/* The middle of a ring already names the slice under the pointer. */}
        {!donut && (
          <ChartTooltip
            isAnimationActive={false}
            content={({ active, payload }) => (active ? <SliceTooltip slice={payload?.[0]?.payload as DonutSlice | undefined} /> : null)}
          />
        )}
        <Pie
          data={slices}
          dataKey="value"
          nameKey="label"
          {...ring}
          innerRadius={donut ? ring.innerRadius : 0}
          paddingAngle={slices.length > 1 ? GAP_DEGREES : 0}
          cornerRadius={MARK_RADIUS}
          stroke="none"
          rootTabIndex={-1}
          animationBegin={0}
          animationDuration={500}
          onMouseEnter={(_, index) => onHighlight(slices[index]?.key ?? null)}
          onMouseLeave={() => onHighlight(null)}
          shape={(sector) => {
            const slice = sector.payload as DonutSlice
            const isHighlighted = slice.key === highlighted
            return (
              <Sector
                {...sector}
                fill={slice.color}
                outerRadius={sector.outerRadius + (isHighlighted ? GROWTH : 0)}
                className="transition-opacity"
                opacity={highlighted === null || isHighlighted ? 1 : 0.3}
              />
            )
          }}
        />
      </PieChart>
    </ChartContainer>
  )
}
