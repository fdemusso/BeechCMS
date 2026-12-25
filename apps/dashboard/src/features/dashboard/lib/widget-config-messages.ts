// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { TFunction } from "i18next"
import type { WidgetConfigIssue } from "@beechcms/core"

export type WidgetConfigStatus = "needs-setup" | "invalid"

/** A widget whose only problems are empty options is not broken, just not set up yet. */
export function widgetConfigStatus(issues: readonly WidgetConfigIssue[]): WidgetConfigStatus {
  return issues.length > 0 && issues.every((issue) => issue.code === "missing_option") ? "needs-setup" : "invalid"
}

const CONFIG = "dashboard.builder.config"

/** The label the settings sheet gives each option; anything else is shown by its path. */
const OPTION_LABEL_KEYS: Readonly<Record<string, string>> = {
  seedSlug: `${CONFIG}.seed.label`,
  statKey: `${CONFIG}.statKey`,
  formula: `${CONFIG}.formula`,
  "formula.op": `${CONFIG}.formula`,
  "formula.column": `${CONFIG}.column`,
  "formula.value": `${CONFIG}.matchValue`,
  "formula.numeratorColumn": `${CONFIG}.numerator`,
  "formula.denominatorColumn": `${CONFIG}.denominator`,
  window: `${CONFIG}.window`,
  label: `${CONFIG}.title`,
  showTrend: `${CONFIG}.showTrend`,
  groupColumn: `${CONFIG}.group.column`,
  color: `${CONFIG}.color`,
  column: `${CONFIG}.column`,
  donut: `${CONFIG}.donut`,
  limit: `${CONFIG}.limit`,
  columns: `${CONFIG}.columns.label`,
  pageSize: `${CONFIG}.pageSize`,
  orderByColumn: `${CONFIG}.orderBy.column`,
  orderDirection: `${CONFIG}.orderDirection`,
  content: `${CONFIG}.content`,
  align: `${CONFIG}.align`,
  variant: `${CONFIG}.variant`,
  totalBytes: `${CONFIG}.totalBytes`,
  filters: "toolbar.filter.tooltip",
}

const FILTER_PART_LABEL_KEYS: Readonly<Record<string, string>> = {
  column: "toolbar.conditionalFormats.field",
  op: `${CONFIG}.filters.condition`,
  compare: `${CONFIG}.filters.compareWith`,
  "compare.kind": `${CONFIG}.filters.compareWith`,
  "compare.value": "automations.actions.editValue.label",
  "compare.expression": `${CONFIG}.filters.day`,
  "compare.column": `${CONFIG}.filters.comparedField`,
}

const FILTER_OPTION = /^filters\.(\d+)(?:\.(.+))?$/

function optionLabel(option: string, t: TFunction): string {
  const filter = FILTER_OPTION.exec(option)
  if (filter) {
    const number = Number(filter[1]) + 1
    const partKey = FILTER_PART_LABEL_KEYS[filter[2] ?? ""]
    return partKey
      ? t(`${CONFIG}.filters.itemPart`, { number, part: t(partKey) })
      : t(`${CONFIG}.filters.item`, { number })
  }
  // `columns.0` is labelled as the list it belongs to.
  const labelKey = OPTION_LABEL_KEYS[option.replace(/\.\d+$/, "")]
  return labelKey ? t(labelKey) : option
}

/** One issue in the reader's language; core's own `message` is written for agents. */
export function widgetIssueText(issue: WidgetConfigIssue, t: TFunction): string {
  const text = t(`dashboard.widgetConfig.issues.${issue.code}`, {
    option: optionLabel(issue.option, t),
    // The texts carry their own quotation marks.
    received: issue.received.replace(/^"(.*)"$/, "$1"),
  })
  if (!issue.suggestion) return text
  return `${text} ${t("dashboard.widgetConfig.didYouMean", { suggestion: issue.suggestion })}`
}
