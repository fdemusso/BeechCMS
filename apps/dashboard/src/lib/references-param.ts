// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Seed } from "@beechcms/core"
import { buildFilterableColumns, type ToolbarFilterGroup } from "@/lib/filter-dsl"

/** `/content/:slug?references=<alias>:<id>`: the entries whose relation `<alias>` points to `<id>`. */
export const REFERENCES_PARAM = "references"

/** Condition id of that prefilter. Like `?status=`, it is a navigation lens and never part of a saved view. */
export const REFERENCES_PREFILTER_CONDITION_ID = "references-prefilter"

/** The content list of `seedSlug`, narrowed to what points to `targetId` when one is given. */
export function referencingEntriesPath(seedSlug: string, alias: string, targetId?: string): string {
  const list = `/content/${seedSlug}`
  return targetId ? `${list}?${new URLSearchParams({ [REFERENCES_PARAM]: `${alias}:${targetId}` })}` : list
}

/** The toolbar filter the param stands for; null when the list cannot filter on that relation. */
export function referencesFilter(seed: Seed | null, param: string | null): ToolbarFilterGroup | null {
  const separator = param?.indexOf(":") ?? -1
  if (!seed || !param || separator < 1) return null
  const alias = param.slice(0, separator)

  const branch = seed.branches.find((candidate) => candidate.alias === alias)
  // A multiple relation lives in its own table: the list has no column to compare.
  if (branch?.type !== "relation" || branch.multiple) return null
  const column = buildFilterableColumns(seed).find((candidate) => candidate.columnId === alias)
  if (!column) return null
  return { ...column, conditions: [{ id: REFERENCES_PREFILTER_CONDITION_ID, op: "eq", value: param.slice(separator + 1) }] }
}
