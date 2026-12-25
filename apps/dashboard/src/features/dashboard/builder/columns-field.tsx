// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useId } from "react"
import { useTranslation } from "react-i18next"
import { MAX_TABLE_WIDGET_COLUMNS, usableWidgetColumns } from "@beechcms/core"

import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { useSchema } from "@/features/shared"
import { widgetColumnLabel } from "../lib/widget-column-label"

export interface ColumnsFieldProps {
  readonly seedSlug: string
  readonly value: readonly string[] | undefined
  readonly onChange: (columns: string[] | undefined) => void
}

/** The fields a table can show; the checked ones keep the order in which they were chosen. */
export function ColumnsField({ seedSlug, value, onChange }: ColumnsFieldProps) {
  const { t } = useTranslation()
  const id = useId()
  const { data: seeds } = useSchema()
  const seed = seeds?.find((candidate) => candidate.slug === seedSlug)
  // The label stays while the schema loads; the choices follow.
  const aliases = seed ? usableWidgetColumns(seed, "display") : []
  // An alias that is no longer a field leaves with the next choice.
  const chosen = (value ?? []).filter((alias) => aliases.includes(alias))

  function toggle(alias: string, checked: boolean) {
    const next = checked ? [...chosen, alias] : chosen.filter((candidate) => candidate !== alias)
    onChange(next.length > 0 ? next : undefined)
  }

  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 text-xs font-medium text-muted-foreground">
        {t("dashboard.builder.config.columns.label")}
      </legend>
      <p className="text-xs text-muted-foreground">{t("dashboard.builder.config.columns.hint")}</p>
      {aliases.map((alias) => {
        const checked = chosen.includes(alias)
        return (
          <div key={alias} className="flex items-center gap-2">
            <Checkbox
              id={`${id}-${alias}`}
              checked={checked}
              disabled={!checked && chosen.length >= MAX_TABLE_WIDGET_COLUMNS}
              onCheckedChange={(next) => toggle(alias, next === true)}
            />
            <Label htmlFor={`${id}-${alias}`} className="text-xs font-normal">
              {widgetColumnLabel(seed!, alias, t)}
            </Label>
          </div>
        )
      })}
    </fieldset>
  )
}
