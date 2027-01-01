// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
} from "recharts"
import { useTranslation } from "react-i18next"
import { formatBucketLabel } from "@/lib/locale"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import type { TimeseriesPoint } from "@beechcms/core"
import type { TimeseriesChartKind } from "./timeseries-chart-widget"

interface TimeseriesChartRechartsProps {
  kind: TimeseriesChartKind
  data: TimeseriesPoint[]
  color: string
  chartConfig: ChartConfig
}

/**
 * Recharts rendering split out so it can be `React.lazy`-loaded.
 * ChartContainer defaults to `aspect-video`, which made the chart height follow its width (~600px on wide screens);
 * `aspect-auto` lets the row height decide, with `min-h-48` as the floor.
 */
export default function TimeseriesChartRecharts({ kind, data, color, chartConfig }: TimeseriesChartRechartsProps) {
  useTranslation() // renders again when the language changes
  const tooltip = (
    <ChartTooltipContent labelFormatter={(_, payload) => formatBucketLabel(String(payload?.[0]?.payload?.label ?? ""))} />
  )

  if (kind === "bar") {
    return (
      <ChartContainer config={chartConfig} className="aspect-auto h-full min-h-48 w-full">
        <BarChart data={data}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickFormatter={formatBucketLabel} tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
          <ChartTooltip content={tooltip} />
          <Bar dataKey="value" fill={color} radius={4} />
        </BarChart>
      </ChartContainer>
    )
  }

  if (kind === "area") {
    return (
      <ChartContainer config={chartConfig} className="aspect-auto h-full min-h-48 w-full">
        <AreaChart data={data}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickFormatter={formatBucketLabel} tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
          <ChartTooltip content={tooltip} />
          <Area dataKey="value" type="monotone" fill={color} fillOpacity={0.2} stroke={color} />
        </AreaChart>
      </ChartContainer>
    )
  }

  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-full min-h-48 w-full">
      <LineChart data={data}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" tickFormatter={formatBucketLabel} tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
        <ChartTooltip content={tooltip} />
        <Line dataKey="value" type="monotone" stroke={color} strokeWidth={2} dot={false} />
      </LineChart>
    </ChartContainer>
  )
}
