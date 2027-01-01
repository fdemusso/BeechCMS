// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { StatWidgetConfig } from "@beechcms/core"
import { resolveIcon } from "@/lib/icon-registry"
import { useWidgetAggregate, useWidgetGrowth, useWidgetTimeseries } from "../../hooks/use-widget-data"
import { numberChange } from "../../lib/number-change"
import { trendValues } from "../../lib/sparkline"
import { statOptions, targetProgress } from "../../lib/stat-options"
import { NumberCard } from "../number-card"
import { WidgetError } from "./_parts/widget-error"

/** Formula-driven KPI card: value from `aggregate`, change from `growth`, trend line from `timeseries`. */
export function StatWidget({ config }: { config: StatWidgetConfig & { seedSlug: string } }) {
  const { t } = useTranslation()
  const { seedSlug, filters, target } = config
  const { formula, window, showChange, trendStyle, lowerIsBetter, write } = statOptions(config)

  // A hook with no content type sends nothing.
  const aggregateQuery = useWidgetAggregate(seedSlug, formula, window, filters)
  const { data: growth } = useWidgetGrowth(showChange ? seedSlug : "", formula, window, filters)
  const { data: series } = useWidgetTimeseries(trendStyle !== "none" ? seedSlug : "", formula, window, "created_at", filters)

  if (aggregateQuery.isError) {
    return <WidgetError onRetry={() => aggregateQuery.refetch()} />
  }

  const value = aggregateQuery.data?.value ?? 0
  return (
    <NumberCard
      title={config.label ?? t("dashboard.widgets.stat.formula.defaultLabel")}
      icon={config.icon && resolveIcon(config.icon)}
      isLoading={aggregateQuery.isLoading}
      value={write(value)}
      {...targetProgress(value, target, write)}
      {...(showChange && {
        change: growth && numberChange(growth, lowerIsBetter),
        caption: t(`dashboard.widgets.stat.comparison.${window}`),
      })}
      {...(trendStyle !== "none" && { trendStyle, trend: trendValues(series?.points ?? [], formula.op, window) })}
    />
  )
}
