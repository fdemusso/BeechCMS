// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { lazy, Suspense } from "react"
import { ChartPie as PieChartIcon } from '@/components/icons'
import type { PieChartWidgetConfig } from "@beechcms/core"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { useShares } from "../../hooks/use-shares"
import { SharesFrame, SharesReadout } from "./_parts/shares-frame"

const RechartsPieChart = lazy(() => import("./pie-chart-recharts"))

export function PieChartWidget({ config, title }: { config: PieChartWidgetConfig; title: string }) {
  const shares = useShares(config)
  const donut = config.donut ?? true
  const half = config.half ?? false

  return (
    <SharesFrame title={title} icon={PieChartIcon} shares={shares} skeletonClassName="h-full min-h-60">
      {/* Capped: an uncapped plot follows the height of the row and made the ring very large. */}
      <div className="relative max-h-72 min-h-52 flex-1">
        <Suspense fallback={<Skeleton className="h-full w-full rounded-lg" />}>
          <RechartsPieChart slices={shares.shown} donut={donut} half={half} highlighted={shares.current?.key ?? null} onHighlight={shares.highlight} />
        </Suspense>
        {donut && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {/* A square as tall as the plot, so the text stays inside the hole however wide the card is. */}
            <div className="relative flex aspect-square h-full max-w-full min-w-0 items-center justify-center">
              <div className={cn("w-1/2 text-center", half && "absolute bottom-1/4")}>
                <SharesReadout shares={shares} centered />
              </div>
            </div>
          </div>
        )}
      </div>
    </SharesFrame>
  )
}
