// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { FilterGroupType, FilterOperator } from "@/lib/filter-dsl"

export type { FilterGroupType, FilterOperator }

export function defaultOperatorForType(type: FilterGroupType): FilterOperator {
  return type === "tags" ? "contains" : "eq"
}

export function operatorRequiresValue(op: FilterOperator): boolean {
  return op !== "is_empty" && op !== "is_not_empty"
}

export function getOperatorOptions(
  type: FilterGroupType,
  t: (key: string) => string
): Array<{ value: FilterOperator; label: string }> {
  const baseOptions: Array<{ value: FilterOperator; label: string }> = [
    { value: "eq", label: t("toolbar.operators.eq") },
    { value: "is_not_empty", label: t("toolbar.operators.is_not_empty") },
    { value: "is_empty", label: t("toolbar.operators.is_empty") },
  ]

  if (type === "number" || type === "date") {
    return [
      { value: "gt", label: t("toolbar.operators.gt") },
      { value: "lt", label: t("toolbar.operators.lt") },
      { value: "gte", label: t("toolbar.operators.gte") },
      { value: "lte", label: t("toolbar.operators.lte") },
      ...baseOptions,
    ]
  }

  if (type === "tags") {
    return [
      { value: "contains", label: t("toolbar.operators.contains") },
      { value: "is_not_empty", label: t("toolbar.operators.is_not_empty") },
      { value: "is_empty", label: t("toolbar.operators.is_empty") },
    ]
  }

  if (type === "select") {
    return [
      { value: "eq", label: t("toolbar.operators.eq") },
      { value: "is_not_empty", label: t("toolbar.operators.is_not_empty") },
      { value: "is_empty", label: t("toolbar.operators.is_empty") },
    ]
  }

  if (type === "text" || type === "system") {
    return [{ value: "contains", label: t("toolbar.operators.contains") }, ...baseOptions]
  }

  return baseOptions
}
