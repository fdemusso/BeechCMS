// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { StatWidgetConfig } from "@beechcms/core"
import { resolveIcon } from "@/lib/icon-registry"
import { formatDecimal } from "@/lib/locale"
import { useWidgetAggregate, useWidgetGrowth, useWidgetTimeseries } from "../../hooks/use-widget-data"
import { numberChange } from "../../lib/number-change"
import { trendValues } from "../../lib/sparkline"
import { NumberCard } from "../number-card"
import { WidgetError } from "./_parts/widget-error"

/** Formula-driven KPI card: value from `aggregate`, change from `growth`, trend line from `timeseries`. */
export function StatWidget({ config }: { config: StatWidgetConfig & { seedSlug: string } }) {
  const { t } = useTranslation()
  const formula = config.formula ?? { op: "count" }
  const window = config.window ?? "month"
  const showTrend = config.showTrend ?? true
  // "All time" has no earlier period to compare with.
  const showChange = showTrend && window !== "all"
  const trendStyle = showTrend ? (config.trendStyle ?? "line") : "none"
  const withAffixes = (number: string) => `${config.prefix ?? ""}${number}${config.suffix ?? ""}`

  // A hook with no content type sends nothing.
  const aggregateQuery = useWidgetAggregate(config.seedSlug, formula, window, config.filters)
  const growthQuery = useWidgetGrowth(showChange ? config.seedSlug : "", formula, window, config.filters)
  const trendQuery = useWidgetTimeseries(trendStyle !== "none" ? config.seedSlug : "", formula, window, "created_at", config.filters)

  if (aggregateQuery.isError) {
    return <WidgetError onRetry={() => aggregateQuery.refetch()} />
  }

  const growth = showChange ? growthQuery.data : undefined
  const value = aggregateQuery.data?.value ?? 0
  return (
    <NumberCard
      title={config.label ?? t("dashboard.widgets.stat.formula.defaultLabel")}
      icon={config.icon ? resolveIcon(config.icon) : undefined}
      isLoading={aggregateQuery.isLoading}
      value={withAffixes(formatDecimal(value))}
      {...(config.target !== undefined && {
        target: withAffixes(formatDecimal(config.target)),
        progress: (value / config.target) * 100,
      })}
      change={growth && numberChange(growth, config.lowerIsBetter ?? false)}
      caption={showChange ? t(`dashboard.widgets.stat.comparison.${window}`) : undefined}
      {...(trendStyle !== "none" && { trendStyle, trend: trendValues(trendQuery.data?.points ?? [], formula.op, window) })}
    />
  )
}
