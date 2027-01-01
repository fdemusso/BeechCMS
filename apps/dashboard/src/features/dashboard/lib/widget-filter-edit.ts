// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { tagOptionValues, type Seed, type WidgetFilter, type WidgetFilterKind, type WidgetFilterOperator } from "@beechcms/core"
import { operatorRequiresValue, type FilterGroupType } from "@/components/filters/filter-operators"

const ENTRY_STATUSES = ["draft", "published", "archived"]

interface FilterValueInput {
  readonly type: FilterGroupType
  readonly selectOptions?: string[]
  readonly availableTags?: string[]
}

/** The input a fixed value is typed in, following the kind of the column. */
export function filterValueInput(seed: Seed, column: string, kind: WidgetFilterKind): FilterValueInput {
  if (column === "status") return { type: "select", selectOptions: ENTRY_STATUSES }
  if (kind === "tags") {
    const branch = seed.branches.find((candidate) => candidate.alias === column)
    const availableTags = branch ? tagOptionValues(branch) : []
    return availableTags.length > 0 ? { type: "tags", availableTags } : { type: "text" }
  }
  return { type: kind === "day" || kind === "instant" ? "date" : kind }
}

/** Keeps of a filter what still means something with another operator. */
export function withOperator(filter: WidgetFilter, op: WidgetFilterOperator): WidgetFilter {
  const keeps = operatorRequiresValue(op) && !(op === "contains" && filter.compare?.kind === "field")
  return { column: filter.column, op, ...(keeps && filter.compare ? { compare: filter.compare } : {}) }
}
