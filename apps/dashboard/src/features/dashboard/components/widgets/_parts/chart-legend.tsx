// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { formatDecimal } from "@/lib/locale"
import { cn } from "@/lib/utils"
import { useLegendFit } from "../../../hooks/use-legend-fit"
import type { DonutSlice } from "../../../lib/donut-slices"
import { formatShare } from "../../../lib/format-share"

interface ChartLegendProps {
  slices: DonutSlice[]
  onToggle: (key: string) => void
  onHighlight: (key: string | null) => void
}

function LegendEntry({ slice }: { slice: DonutSlice }) {
  return (
    <>
      <span
        className={cn("size-2 shrink-0 rounded-full", slice.hidden && "opacity-30")}
        style={{ backgroundColor: slice.color }}
      />
      <span className={cn("max-w-32 truncate text-foreground", slice.hidden && "text-muted-foreground line-through")}>{slice.label}</span>
      {!slice.hidden && <span className="text-muted-foreground tabular-nums">{formatShare(slice.percent)}</span>}
    </>
  )
}

/** The names and shares of the slices, on one row: the ones that do not fit are behind "+N more". A click hides a slice. */
export function ChartLegend({ slices, onToggle, onHighlight }: ChartLegendProps) {
  const { t } = useTranslation()
  const contentKey = slices.map((slice) => `${slice.label} ${slice.hidden ? "" : slice.percent}`).join("|")
  const { rowRef, rulerRef, fitting } = useLegendFit(slices.length, contentKey)

  const entryButton = (slice: DonutSlice, className: string, details?: string) => (
    <Button
      key={slice.key}
      type="button"
      variant="ghost"
      size="xs"
      className={cn("gap-1.5 font-normal", className)}
      aria-pressed={!slice.hidden}
      onClick={() => onToggle(slice.key)}
      onMouseEnter={() => onHighlight(slice.key)}
      onMouseLeave={() => onHighlight(null)}
      onFocus={() => onHighlight(slice.key)}
      onBlur={() => onHighlight(null)}
    >
      <LegendEntry slice={slice} />
      {details && <span className="ml-auto pl-3 font-medium text-foreground tabular-nums">{details}</span>}
    </Button>
  )

  return (
    <div className="relative shrink-0">
      <div ref={rowRef} className="flex items-center justify-center gap-0.5">
        {slices.slice(0, fitting).map((slice) => entryButton(slice, "px-1.5"))}
        {fitting < slices.length && (
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="xs" className="px-1.5 font-normal text-muted-foreground">
                {t("dashboard.widgets.chart.more", { count: slices.length - fitting })}
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" align="end" className="max-h-64 w-60 gap-0.5 overflow-y-auto p-1.5">
              {slices.map((slice) => entryButton(slice, "w-full justify-start", formatDecimal(slice.value)))}
            </PopoverContent>
          </Popover>
        )}
      </div>

      {/* The same entries at their natural width, clipped to nothing: this is what gets measured. */}
      <div aria-hidden="true" className="invisible absolute size-0 overflow-hidden">
        <div ref={rulerRef} className="flex w-max gap-0.5">
          {slices.map((slice) => (
            <span key={slice.key} className="flex items-center gap-1.5 border border-transparent px-1.5 text-xs">
              <LegendEntry slice={slice} />
            </span>
          ))}
          <span className="border border-transparent px-1.5 text-xs">{t("dashboard.widgets.chart.more", { count: slices.length })}</span>
        </div>
      </div>
    </div>
  )
}
