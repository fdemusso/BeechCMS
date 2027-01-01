// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import i18n from "i18next"
import { arrayMove } from "@dnd-kit/sortable"
import { isSingleChoiceTags, type DashboardView, type Seed } from "@beechcms/core"
import type {
  ConditionalFormatRule,
  ConditionalFormatTarget,
  ConditionalFormatTextStyle,
  ConditionalFormatTone,
} from "@/lib/conditional-format"

import type { ToolbarTool, ViewSetting } from "@/features/shared"
import type { FilterableColumn, FilterGroupType, FilterOperator } from "@/lib/filter-dsl"
export type { ToolbarTool }

export interface UserViewInstance {
  id: string
  label: string
  type: DashboardView
  enabledTools: ToolbarTool[]
  settings: readonly ViewSetting[]
  conditionalFormats?: ConditionalFormatRule[]
}

/** New tab order after dragging `activeId` onto `overId`; null when nothing moves. */
export function moveViewId(ids: readonly string[], activeId: string, overId: string | null): string[] | null {
  if (overId === null || activeId === overId) return null
  const fromIndex = ids.indexOf(activeId)
  const toIndex = ids.indexOf(overId)
  if (fromIndex === -1 || toIndex === -1) return null
  return arrayMove([...ids], fromIndex, toIndex)
}

export interface ToolbarFilterCondition {
  id: string
  op: FilterOperator
  value: string | number | boolean | null
}

export interface ToolbarFilterGroup {
  columnId: string
  label: string
  type: FilterGroupType
  conditions: ToolbarFilterCondition[]
  selectOptions?: string[]
}

export type ToolbarFiltersState = Record<string, ToolbarFilterGroup>

export const MAX_CONDITIONS_PER_FILTER = 3

export const DEFAULT_ENABLED_TOOLS: ToolbarTool[] = [
  "filter",
  "sort",
  "automation",
  "search",
  "settings",
  "create",
  "transfer",
]

export const DEFAULT_VIEW_SETTINGS: readonly ViewSetting[] = [
  "groupBy",
  "conditionalFormats",
  "columns",
  "pageSize",
  "density",
]

/** Labels live in `toolbar.conditionalFormats.tone.<value>`. */
export const CONDITIONAL_TONE_OPTIONS: Array<{ value: ConditionalFormatTone }> = [
  { value: "success" },
  { value: "warning" },
  { value: "danger" },
  { value: "info" },
  { value: "neutral" },
]

export function normalizeConditionalTarget(value: unknown): ConditionalFormatTarget {
  return value === "field" ? "field" : "element"
}

export function normalizeTextStyles(value: unknown): ConditionalFormatTextStyle[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (style): style is ConditionalFormatTextStyle =>
      style === "bold" || style === "italic" || style === "underline"
  )
}

export function getConditionalToneStripClass(tone: ConditionalFormatTone): string {
  switch (tone) {
    case "success":
      return "bg-status-live/70"
    case "warning":
      return "bg-status-warning/70"
    case "danger":
      return "bg-destructive/70"
    case "info":
      return "bg-status-info/70"
    case "neutral":
    default:
      return "bg-muted-foreground/40"
  }
}

export function generateConditionId(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

const FORMATTABLE_TYPES: ReadonlySet<FilterGroupType> = new Set(["select", "number", "date", "boolean", "tags"])

/** Conditional colors can colour columns of these types only. */
export function isFormattableColumn(col: FilterableColumn): boolean {
  return FORMATTABLE_TYPES.has(col.type)
}

/** A new, enabled rule for `col`, with one empty condition. */
export function buildConditionalRule(col: FilterableColumn, priority: number): ConditionalFormatRule {
  return {
    id: generateConditionId(),
    enabled: true,
    priority,
    label: col.label,
    columnId: col.columnId,
    group: {
      columnId: col.columnId,
      label: col.label,
      type: col.type,
      selectOptions: col.selectOptions,
      conditions: [{ id: generateConditionId(), op: col.type === "tags" ? "contains" : "eq", value: null }],
    },
    tone: "warning",
    target: "element",
    textStyles: [],
  }
}

export { buildFilterableColumns, type FilterableColumn } from "@/lib/filter-dsl"

type GroupableSection = "recommended" | "other"

export interface GroupableColumn {
  columnId: string
  label: string
  section: GroupableSection
  branchType?: string
}

export function getGroupableColumns(
  seed: Seed,
  availableStatusOptions: string[] = [],
  statusLabel: string = i18n.t("content.table.status")
): GroupableColumn[] {
  const result: GroupableColumn[] = []
  // The status column exists only when the seed has the draft workflow.
  if (seed.allowDrafts) {
    const statusSection: GroupableSection =
      availableStatusOptions.length > 0 && availableStatusOptions.length <= 8
        ? "recommended"
        : "other"
    result.push({ columnId: "status", label: statusLabel, section: statusSection })
  }

  for (const branch of seed.branches) {
    if (branch.type === "boolean") {
      result.push({
        columnId: branch.alias,
        label: branch.label,
        section: "recommended",
        branchType: "boolean",
      })
    } else if (branch.type === "date") {
      result.push({
        columnId: branch.alias,
        label: branch.label,
        section: "recommended",
        branchType: "date",
      })
    } else if (branch.type === "text") {
      result.push({ columnId: branch.alias, label: branch.label, section: "other" })
    } else if (branch.type === "number") {
      result.push({ columnId: branch.alias, label: branch.label, section: "other" })
    } else if (isSingleChoiceTags(branch)) {
      result.push({
        columnId: branch.alias,
        label: branch.label,
        section: "recommended",
        branchType: "tags",
      })
    }
  }

  return result
}
