// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Fragment, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  comparableWidgetColumns,
  filterableWidgetColumns,
  formatRelativeDay,
  MAX_RELATIVE_DAYS,
  MAX_WIDGET_FILTERS,
  parseRelativeDay,
  tagOptionValues,
  widgetFilterKind,
  widgetFilterOperators,
  type Seed,
  type WidgetFilter,
  type WidgetFilterKind,
  type WidgetFilterOperand,
  type WidgetFilterOperator,
} from "@beechcms/core"

import { FilterConditionInput } from "@/components/filters/filter-condition-input"
import { operatorRequiresValue, type FilterGroupType } from "@/components/filters/filter-operators"
import { Plus, Trash2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { isStatus } from "@/components/ui/status"
import { useSchema } from "@/features/shared"
import { widgetColumnLabel } from "../lib/widget-column-label"
import { FieldRow } from "./config-fields"

const FILTERS = "dashboard.builder.config.filters"
const ENTRY_STATUSES = ["draft", "published", "archived"]

type CompareKind = WidgetFilterOperand["kind"]

const COMPARE_LABEL_KEYS: Record<CompareKind, string> = {
  value: `${FILTERS}.fixedValue`,
  date: `${FILTERS}.relativeDay`,
  field: `${FILTERS}.otherField`,
}

interface PickerProps {
  readonly label: string
  readonly value: string | undefined
  readonly options: ReadonlyArray<{ value: string; label: string }>
  readonly onChange: (value: string) => void
}

function Picker({ label, value, options, onChange }: PickerProps) {
  return (
    <FieldRow label={label}>
      {(id) => (
        <Select value={value || ""} onValueChange={onChange}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue placeholder="—" />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FieldRow>
  )
}

type DayDirection = "today" | "after" | "before"

/** "Today", or a number of days after or before it. */
function DayOperand({ expression, onChange }: { readonly expression: string; readonly onChange: (next: string) => void }) {
  const { t } = useTranslation()
  const offset = parseRelativeDay(expression)
  // The direction is chosen before the number is typed, when there is no expression yet to read it from.
  const [chosen, setChosen] = useState<DayDirection | undefined>(undefined)
  let direction = chosen
  if (offset !== null && offset !== 0) direction = offset > 0 ? "after" : "before"
  else if (offset === 0 && (direction === undefined || direction === "today")) direction = "today"

  const format = (next: DayDirection, days: number) => formatRelativeDay(next === "before" ? -days : days)
  const days = offset === null ? undefined : Math.abs(offset)

  return (
    <>
      <Picker
        label={t(`${FILTERS}.day`)}
        value={direction}
        options={[
          { value: "today", label: t("calendar.presetToday") },
          { value: "after", label: t(`${FILTERS}.daysAfter`) },
          { value: "before", label: t(`${FILTERS}.daysBefore`) },
        ]}
        onChange={(value) => {
          const next = value as DayDirection
          setChosen(next)
          if (next === "today") onChange(formatRelativeDay(0))
          else onChange(days ? format(next, days) : "")
        }}
      />
      {(direction === "after" || direction === "before") && (
        <FieldRow label={t(`${FILTERS}.dayCount`)}>
          <Input
            type="number"
            min={0}
            max={MAX_RELATIVE_DAYS}
            value={days ?? ""}
            onChange={(event) => {
              const raw = event.target.value
              setChosen(direction)
              onChange(raw === "" ? "" : format(direction, Math.trunc(Math.abs(Number(raw)))))
            }}
          />
        </FieldRow>
      )}
    </>
  )
}

/** The input a fixed value is typed in, following the kind of the column. */
function valueInput(seed: Seed, column: string, kind: WidgetFilterKind) {
  if (column === "status") return { type: "select" as FilterGroupType, selectOptions: ENTRY_STATUSES }
  if (kind === "tags") {
    const branch = seed.branches.find((candidate) => candidate.alias === column)
    const availableTags = branch ? tagOptionValues(branch) : []
    return availableTags.length > 0
      ? { type: "tags" as FilterGroupType, availableTags }
      : { type: "text" as FilterGroupType }
  }
  const type: FilterGroupType = kind === "day" || kind === "instant" ? "date" : kind
  return { type }
}

/** Keeps of a filter what still means something with another operator. */
function withOperator(filter: WidgetFilter, op: WidgetFilterOperator): WidgetFilter {
  const keeps = operatorRequiresValue(op) && !(op === "contains" && filter.compare?.kind === "field")
  return { column: filter.column, op, ...(keeps && filter.compare ? { compare: filter.compare } : {}) }
}

interface FilterBlockProps {
  readonly seed: Seed
  readonly filter: WidgetFilter
  readonly position: number
  readonly onChange: (next: WidgetFilter) => void
  readonly onRemove: () => void
}

function FilterBlock({ seed, filter, position, onChange, onRemove }: FilterBlockProps) {
  const { t } = useTranslation()
  const { column, op, compare } = filter
  const kind = widgetFilterKind(seed, column)
  const columnOptions = (aliases: readonly string[]) =>
    aliases.map((alias) => ({ value: alias, label: widgetColumnLabel(seed, alias, t) }))

  const comparable = comparableWidgetColumns(seed, column)
  const compareKinds: CompareKind[] = ["value"]
  if (kind === "day" || kind === "instant") compareKinds.push("date")
  if (comparable.length > 0 && op !== "contains") compareKinds.push("field")
  const compareKind = compare?.kind ?? "value"

  function setColumn(next: string) {
    const nextKind = widgetFilterKind(seed, next)
    if (!nextKind) return
    if (nextKind !== kind) {
      onChange({ column: next, op: widgetFilterOperators(nextKind)[0] })
      return
    }
    const comparesItself = compare?.kind === "field" && compare.column === next
    onChange({ column: next, op, ...(compare && !comparesItself ? { compare } : {}) })
  }

  /** No operand is invented: a day or a field starts empty, and the issue list says what is missing. */
  function setCompareKind(next: CompareKind) {
    if (next === "date") onChange({ column, op, compare: { kind: "date", expression: "" } })
    else if (next === "field") onChange({ column, op, compare: { kind: "field", column: "" } })
    else onChange({ column, op })
  }

  function setValue(value: string | number | boolean | null) {
    onChange({ column, op, ...(value === null || value === "" ? {} : { compare: { kind: "value", value } }) })
  }

  return (
    <div
      role="group"
      aria-label={t(`${FILTERS}.item`, { number: position })}
      className="space-y-2 rounded-lg border border-border p-3"
    >
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Picker
            label={t("toolbar.conditionalFormats.field")}
            value={column}
            options={columnOptions(filterableWidgetColumns(seed))}
            onChange={setColumn}
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t("automations.actions.removeFilter")}
          onClick={onRemove}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      {kind && (
        <>
          <Picker
            label={t(`${FILTERS}.condition`)}
            value={op}
            options={widgetFilterOperators(kind).map((operator) => ({
              value: operator,
              label: t(`toolbar.operators.${operator}`),
            }))}
            onChange={(next) => onChange(withOperator(filter, next as WidgetFilterOperator))}
          />

          {operatorRequiresValue(op) && (
            <>
              {(compareKinds.length > 1 || !compareKinds.includes(compareKind)) && (
                <Picker
                  label={t(`${FILTERS}.compareWith`)}
                  value={compareKind}
                  options={compareKinds.map((value) => ({ value, label: t(COMPARE_LABEL_KEYS[value]) }))}
                  onChange={(next) => setCompareKind(next as CompareKind)}
                />
              )}

              {compareKind === "value" && (
                <FieldRow label={t("automations.actions.editValue.label")}>
                  {(id) => (
                    <FilterConditionInput
                      // A value typed for one field does not stay in the box of another.
                      key={column}
                      id={id}
                      {...valueInput(seed, column, kind)}
                      optionLabel={(option) => (isStatus(option) ? t(`status.${option}`) : option)}
                      value={compare?.kind === "value" ? compare.value : null}
                      onChange={setValue}
                      className="w-full"
                    />
                  )}
                </FieldRow>
              )}

              {compare?.kind === "date" && (
                <DayOperand
                  expression={compare.expression}
                  onChange={(expression) => onChange({ column, op, compare: { kind: "date", expression } })}
                />
              )}

              {compare?.kind === "field" && (
                <Picker
                  label={t(`${FILTERS}.comparedField`)}
                  value={compare.column}
                  options={columnOptions(comparable)}
                  onChange={(other) => onChange({ column, op, compare: { kind: "field", column: other } })}
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}

export interface FiltersEditorProps {
  seedSlug: string
  value: readonly WidgetFilter[] | undefined
  onChange: (filters: WidgetFilter[] | undefined) => void
}

export function FiltersEditor({ seedSlug, value, onChange }: FiltersEditorProps) {
  const { t } = useTranslation()
  const { data: seeds } = useSchema()
  // Keys that survive a removal, so the block below does not inherit the state of the one removed.
  const [rowKeys, setRowKeys] = useState<number[]>([])
  const seed = seeds?.find((candidate) => candidate.slug === seedSlug)
  if (!seed) return null

  const filters = value ?? []
  const keys = filters.map((_, index) => rowKeys[index] ?? index)
  const [firstColumn] = filterableWidgetColumns(seed)

  const emit = (next: WidgetFilter[]) => onChange(next.length > 0 ? next : undefined)

  function addFilter() {
    const kind = widgetFilterKind(seed!, firstColumn)!
    setRowKeys([...keys, Math.max(-1, ...keys) + 1])
    emit([...filters, { column: firstColumn, op: widgetFilterOperators(kind)[0] }])
  }

  function removeFilter(index: number) {
    setRowKeys(keys.filter((_, position) => position !== index))
    emit(filters.filter((_, position) => position !== index))
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{t("toolbar.filter.tooltip")}</p>
      {filters.map((filter, index) => (
        <Fragment key={keys[index]}>
          {index > 0 && <p className="text-xs text-muted-foreground">{t("automations.when.and")}</p>}
          <FilterBlock
            seed={seed}
            filter={filter}
            position={index + 1}
            onChange={(next) => emit(filters.map((current, position) => (position === index ? next : current)))}
            onRemove={() => removeFilter(index)}
          />
        </Fragment>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!firstColumn || filters.length >= MAX_WIDGET_FILTERS}
        onClick={addFilter}
      >
        <Plus className="size-3.5" />
        {t("toolbar.filter.addFilter")}
      </Button>
    </div>
  )
}
