// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useId } from "react"
import { useTranslation } from "react-i18next"
import { ArrowDownLeft, ArrowUpRight } from "@/components/icons"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import type { IconComponent } from "@/lib/icon-registry"
import { formatDecimal } from "@/lib/locale"
import { cn } from "@/lib/utils"
import { MARK_RADIUS } from "../lib/donut-slices"
import type { NumberChange } from "../lib/number-change"
import { sparklineBars, sparklinePaths } from "../lib/sparkline"

interface NumberCardProps {
  title: string
  /** Already written for reading. `null` when the number could not be read, which is not zero. */
  value: string | null
  isLoading?: boolean
  icon?: IconComponent
  /** Change against the comparison period. */
  change?: NumberChange
  /** What the number covers, or what the change is measured against. */
  caption?: string
  /** The values of the small chart across the bottom of the card. */
  trend?: readonly number[]
  trendStyle?: "line" | "bar"
  /** How much of a whole the number has reached, 0 to 100. */
  progress?: number
  /** That whole, written for reading, at the end of the bar: beside the value it would leave no room for the number. */
  target?: string
}

const CHANGE_ARROWS = { up: ArrowUpRight, down: ArrowDownLeft, flat: null }
const CHANGE_TONES = {
  good: "text-status-live-foreground",
  bad: "text-status-danger-foreground",
  neutral: "text-muted-foreground",
}

function SparklineLine({ values }: { values: readonly number[] }) {
  const gradientId = useId()
  const { line, area } = sparklinePaths(values, MARK_RADIUS)
  return (
    <svg
      aria-hidden="true"
      data-slot="sparkline"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-12 w-full text-chart-1"
    >
      <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
        <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
      </linearGradient>
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** Boxes and not SVG: the stretch of the line's drawing would turn round corners into ovals. */
function SparklineBars({ values }: { values: readonly number[] }) {
  return (
    <div aria-hidden="true" data-slot="sparkline" className="pointer-events-none absolute inset-x-5 bottom-3 flex h-10 items-end gap-1.5">
      {sparklineBars(values).map((height, index) => (
        <div key={index} className="min-w-0 flex-1 bg-chart-1" style={{ height: `${height}%`, borderRadius: MARK_RADIUS }} />
      ))}
    </div>
  )
}

function ChangeLabel({ change }: { change: NumberChange }) {
  const Arrow = CHANGE_ARROWS[change.direction]
  return (
    <span className={cn("flex shrink-0 items-center gap-0.5 font-medium tabular-nums", CHANGE_TONES[change.tone])}>
      {Arrow && <Arrow aria-hidden="true" className="size-4" />}
      {change.direction !== "flat" && <span className="sr-only">{change.direction === "up" ? "+" : "−"}</span>}
      {formatDecimal(change.percent / 100, { style: "percent", maximumFractionDigits: 1 })}
    </span>
  )
}

/** The line under the number. Nothing at all when there is nothing to say. */
function CardNote({ change, note }: { change?: NumberChange; note?: string }) {
  if (!change && !note) return null
  return (
    <p className="flex min-w-0 items-center gap-1 text-sm">
      {change && <ChangeLabel change={change} />}
      {note && <span className="truncate text-muted-foreground" title={note}>{note}</span>}
    </p>
  )
}

function CardProgress({ label, progress, target }: { label: string; progress: number; target?: string }) {
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <Progress value={Math.max(0, Math.min(progress, 100))} aria-label={label} className="min-w-0 flex-1 bg-muted-strong" />
      {target && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{target}</span>}
    </div>
  )
}

const VALUE_CLASS = "truncate font-heading text-5xl font-bold tabular-nums"

function CardBody({ title, value, isLoading, change, caption, progress, target }: NumberCardProps) {
  const { t } = useTranslation()
  if (isLoading) {
    return (
      <>
        <Skeleton className="my-1 h-8 w-28" />
        <Skeleton className="h-4 w-32" />
      </>
    )
  }
  if (value === null) {
    return (
      <>
        <p className={cn(VALUE_CLASS, "text-muted-foreground")}>—</p>
        <CardNote note={t("dashboard.widgets.chart.empty.title")} />
      </>
    )
  }
  return (
    <>
      <p className={cn(VALUE_CLASS, "text-foreground")}>{value}</p>
      <CardNote change={change} note={caption} />
      {progress !== undefined && <CardProgress label={title} progress={progress} target={target} />}
    </>
  )
}

/**
 * One number, how it changed and its trend. The layout follows the NumberCard of Frappe UI (MIT): everything hangs
 * from the top of the card, so the numbers of a row line up whatever each card shows under them.
 */
export function NumberCard(props: NumberCardProps) {
  const { title, value, isLoading, icon: Icon, trend, trendStyle = "line" } = props
  const hasTrend = !isLoading && value !== null && trend !== undefined && trend.length > 1
  const Sparkline = trendStyle === "bar" ? SparklineBars : SparklineLine

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg border border-border bg-card px-5 py-4 transition-colors hover:border-border/80">
      {hasTrend && <Sparkline values={trend} />}
      <div className={cn("relative flex min-w-0 flex-col gap-1", hasTrend && "pb-10")}>
        <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          {Icon && <Icon className="size-4 shrink-0" />}
          <span className="truncate" title={title}>{title}</span>
        </p>
        <CardBody {...props} />
      </div>
    </div>
  )
}
