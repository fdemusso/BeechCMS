// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** What a content table's columns do, without how they look: `components/content-columns.tsx` renders them. */

import type { ColumnDef, Table } from "@tanstack/react-table"
import type { InferResponseType } from "hono/client"
import { isSingleChoiceTags, type Seed } from "@beechcms/core"
import type { rpc } from "@/lib/rpc"
import { extractTagNames } from "@/lib/tags-utils"
import { booleanAggFn, getDateGroupValue, type DateGroupPrecision } from "./dynamic-columns-aggregation"

export { computeMaxLengths } from "./dynamic-columns-lengths"
export { DEFAULT_DATE_GROUP_PRECISION } from "./dynamic-columns-aggregation"
export type { DateGroupPrecision } from "./dynamic-columns-aggregation"

type SeedBranch = Seed["branches"][number]

/**
 * A CMS content entry as `GET /content/:slug/:id` (and the list items) send it: the system columns
 * at top level, the seed's fields inside `data`. `data` is widened from the serialized JSON type
 * because its keys are the seed's aliases, decided at runtime, and the dashboard derives new
 * entries from it (localization, optimistic updates). `has_pending_draft` is optional because the
 * client also builds entries itself (relation label stubs) that no server read produced.
 */
type ContentEntryResponse = InferResponseType<(typeof rpc.api.content)[":slug"][":id"]["$get"]>

export type ContentEntry = Omit<ContentEntryResponse, "data" | "has_pending_draft"> & {
  data: Record<string, unknown>
  /** Flag showing if a newer draft exists that has not been published yet. */
  has_pending_draft?: boolean
}

/**
 * Columns hidden until the user decides otherwise: id, slug, created_at, status (only meaningful
 * when the seed has drafts) and json branches named like metadata.
 */
export function defaultHiddenColumns(seed: Seed): string[] {
  const hidden = ["id", "slug", "created_at", ...(seed.allowDrafts ? [] : ["status"])]
  const metaAliases = seed.branches
    .filter(
      (b) =>
        b.type === "json" &&
        (b.alias.toLowerCase().includes("metadata") || b.alias.toLowerCase().includes("metadati"))
    )
    .map((b) => b.alias)
  return [...hidden, ...metaAliases]
}

/** How a branch's column sorts, groups and aggregates. */
export function branchColumnBehavior(
  branch: SeedBranch,
  datePrecision: DateGroupPrecision,
): Pick<ColumnDef<ContentEntry>, "enableSorting" | "getGroupingValue" | "aggregationFn"> {
  switch (branch.type) {
    case "tags":
      if (!isSingleChoiceTags(branch)) return { enableSorting: false, aggregationFn: "count" }
      // Without it TanStack groups an array by identity: one group per row.
      return { getGroupingValue: (row) => extractTagNames(row.data[branch.alias])[0] ?? "", aggregationFn: "count" }
    case "date":
      return { getGroupingValue: (row) => getDateGroupValue(row.data[branch.alias], datePrecision), aggregationFn: "count" }
    case "boolean":
      return { aggregationFn: booleanAggFn }
    case "number":
      return { aggregationFn: "sum" }
    default:
      return { aggregationFn: "count" }
  }
}

/** Plain decimal numbers without an explicit `decimals`: the only case where the column picks its own. */
function usesPlainDecimals(branch: Seed["branches"][number]) {
  const options = branch.numberOptions
  return options?.decimals == null && options?.control !== "rating" && (options?.format ?? "decimal") === "decimal"
}

/**
 * How a column shows its values. `maxLength` truncates text; for a number branch it carries the fraction digits found
 * in the data, so every value in the column shows the same decimals (e.g. 12,50 next to 3,25).
 */
export function branchDisplay(
  branch: SeedBranch,
  maxLength: number | undefined,
): { branch: SeedBranch; options: { maxLength: number } | undefined } {
  if (typeof maxLength !== "number") return { branch, options: undefined }
  if (branch.type !== "number") return { branch, options: { maxLength } }
  if (!usesPlainDecimals(branch)) return { branch, options: undefined }
  return { branch: { ...branch, numberOptions: { ...branch.numberOptions, decimals: maxLength } }, options: undefined }
}

/**
 * Leaf rows of the current page only: group rows are never selectable, so TanStack's getIsAllPageRowsSelected()
 * stays false when grouping is on.
 */
function selectablePageRows(table: Table<ContentEntry>) {
  return table.getRowModel().flatRows.filter((row) => !row.getIsGrouped() && row.getCanSelect())
}

export function arePageRowsSelected(table: Table<ContentEntry>): boolean {
  const rows = selectablePageRows(table)
  return rows.length > 0 && rows.every((row) => row.getIsSelected())
}

/**
 * Selects every row of the page, or none when all are. Reads the live state and applies a single update: separate
 * toggleSelected calls in one tick overwrite each other.
 */
export function togglePageRows(table: Table<ContentEntry>): void {
  const rows = selectablePageRows(table)
  const deselect = arePageRowsSelected(table)
  table.setRowSelection((old) => {
    const next = { ...old }
    for (const row of rows) {
      if (deselect) delete next[row.id]
      else next[row.id] = true
    }
    return next
  })
}
