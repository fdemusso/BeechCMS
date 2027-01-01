// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useTranslation } from "react-i18next"
import type { PercentageBarWidgetConfig, WidgetWindow } from "@beechcms/core"
import { buildDonutSlices, DEFAULT_SLICE_LIMIT, toggleSlice, visibleTotal } from "../lib/donut-slices"
import { useWidgetDistribution } from "./use-widget-data"

const NOTHING_HIDDEN: ReadonlySet<string> = new Set()

/** The slices of a widget that shows parts of a whole, with the ones the legend hid and the one under the pointer. */
export function useShares(config: PercentageBarWidgetConfig) {
  const { t } = useTranslation()
  const [window, setWindow] = useState<WidgetWindow>(config.window ?? "all")
  const [hidden, setHidden] = useState(NOTHING_HIDDEN)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const { data, isLoading, isError, refetch } = useWidgetDistribution(
    config.seedSlug,
    config.column,
    window,
    config.limit ?? DEFAULT_SLICE_LIMIT,
    config.formula,
    config.filters,
  )

  const slices = data ? buildDonutSlices(data, t("dashboard.widgets.chart.other"), hidden) : []
  const shown = slices.filter((slice) => !slice.hidden)

  return {
    isLoading,
    isError,
    refetch,
    window,
    changeWindow: (next: WidgetWindow) => {
      setWindow(next)
      setHidden(NOTHING_HIDDEN)
    },
    slices,
    shown,
    total: visibleTotal(slices),
    /** The slice under the pointer. A hidden one is never current. */
    current: shown.find((slice) => slice.key === highlighted),
    highlight: setHighlighted,
    toggle: (key: string) => setHidden(toggleSlice(slices, key)),
  }
}

export type Shares = ReturnType<typeof useShares>
