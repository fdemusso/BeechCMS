// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import type { IconComponent } from "@/lib/icon-registry"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import type { Shares } from "../../../hooks/use-shares"
import { formatCenterValue, formatShare } from "../../../lib/format-share"
import { DashboardWidgetShell } from "../../dashboard-widget-shell"
import { ChartLegend } from "./chart-legend"
import { WidgetDateFilter } from "./widget-date-filter"
import { WidgetEmpty } from "./widget-empty"
import { WidgetError } from "./widget-error"

/** The value and the name of the slice under the pointer, or the total. */
export function SharesReadout({ shares: { current, total }, centered = false }: { shares: Shares; centered?: boolean }) {
  const { t } = useTranslation()
  return (
    <>
      <p className="truncate font-heading text-2xl font-bold text-foreground tabular-nums">{formatCenterValue(current?.value ?? total)}</p>
      <p className={cn("flex items-baseline gap-1 text-xs text-muted-foreground", centered && "justify-center")}>
        <span className="min-w-0 truncate">{current?.label ?? t("dashboard.widgets.chart.total")}</span>
        {current && <span className="shrink-0 tabular-nums">{formatShare(current.percent)}</span>}
      </p>
    </>
  )
}

interface SharesFrameProps {
  title: string
  icon: IconComponent
  shares: Shares
  /** Height of the placeholder, as tall as the plot it stands for. */
  skeletonClassName: string
  /** The plot, drawn only when there are slices. */
  children: ReactNode
}

/** What the pie chart and the percentage bar have in common: the card, its period, its three states and the legend. */
export function SharesFrame({ title, icon, shares, skeletonClassName, children }: SharesFrameProps) {
  const { t } = useTranslation()

  let body = (
    <div className="flex h-full flex-col justify-center gap-3">
      {children}
      <ChartLegend slices={shares.slices} onToggle={shares.toggle} onHighlight={shares.highlight} />
    </div>
  )
  if (shares.isLoading) body = <Skeleton className={cn("w-full rounded-lg", skeletonClassName)} />
  else if (shares.isError) body = <WidgetError onRetry={() => shares.refetch()} />
  else if (shares.slices.length === 0) {
    body = <WidgetEmpty icon={icon} title={t("dashboard.widgets.chart.empty.title")} description={t("dashboard.widgets.chart.empty.description")} />
  }

  return (
    <DashboardWidgetShell title={title} icon={icon} action={<WidgetDateFilter value={shares.window} onChange={shares.changeWindow} />}>
      {body}
    </DashboardWidgetShell>
  )
}
