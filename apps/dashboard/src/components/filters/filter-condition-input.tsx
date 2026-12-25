// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useId } from "react"
import { useTranslation } from "react-i18next"
import { SortV as ArrowUpDown } from '@/components/icons'
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DatePickerInput } from "@/components/ui/date-picker-input"
import type { FilterGroupType } from "@/lib/filter-dsl"

interface FilterConditionInputProps {
  readonly type: FilterGroupType
  readonly value: string | number | boolean | null
  readonly onChange: (value: string | number | boolean | null) => void
  readonly selectOptions?: string[]
  /** How an option of a `select` reads; its raw value when absent. */
  readonly optionLabel?: (option: string) => string
  readonly availableTags?: string[]
  readonly className?: string
  readonly textClassName?: string
  readonly buttonPlaceholder?: string
  /** Ties an outside label to the control. */
  readonly id?: string
}

export function FilterConditionInput({
  type,
  value,
  onChange,
  selectOptions = [],
  optionLabel = (option) => option,
  availableTags = [],
  className = "h-8 flex-1",
  textClassName = "text-xs",
  buttonPlaceholder,
  id,
}: FilterConditionInputProps) {
  const { t } = useTranslation()
  const dateInputId = useId()
  const valuePlaceholder = t("toolbar.conditionInput.value")
  const choosePlaceholder = buttonPlaceholder ?? t("toolbar.conditionInput.choose")

  switch (type) {
    case "number":
      return (
        <Input
          id={id}
          type="number"
          value={typeof value === "number" ? String(value) : ""}
          onChange={(e) => {
            const raw = e.target.value
            onChange(raw.trim() === "" ? null : Number(raw))
          }}
          className={`${className} ${textClassName}`.trim()}
          placeholder={valuePlaceholder}
        />
      )

    case "date": {
      return (
        // dateFormat: no caller passes one yet, so DEFAULT_DATE_FORMAT applies
        <DatePickerInput
          id={id ?? dateInputId}
          value={value as string | null}
          onChange={onChange}
          placeholder={choosePlaceholder}
        />
      )
    }

    case "boolean": {
      let selectValue = ""
      if (value === true) selectValue = "true"
      else if (value === false) selectValue = "false"
      const handleValueChange = (v: string) => {
        if (v === "true") return onChange(true)
        if (v === "false") return onChange(false)
        return onChange(null)
      }
      return (
        <Select value={selectValue} onValueChange={handleValueChange}>
          <SelectTrigger id={id} size="sm" className={`${className} !rounded-lg ${textClassName}`.trim()}>
            <SelectValue placeholder={valuePlaceholder} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">{t("toolbar.conditionInput.true")}</SelectItem>
            <SelectItem value="false">{t("toolbar.conditionInput.false")}</SelectItem>
          </SelectContent>
        </Select>
      )
    }

    case "select":
      return (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="outline"
              size="sm"
              className={`${className} rounded-lg justify-between ${textClassName}`.trim()}
            >
              <span className="truncate">
                {typeof value === "string" && value ? optionLabel(value) : choosePlaceholder}
              </span>
              <ArrowUpDown className="size-3.5 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 p-1">
            {selectOptions.map((opt) => (
              <DropdownMenuItem
                key={opt}
                className={cn("h-8 px-2 text-xs", value === opt && "bg-secondary")}
                onSelect={() => onChange(opt)}
              >
                {optionLabel(opt)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )

    case "tags":
      return (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="outline"
              size="sm"
              className={`${className} rounded-lg justify-between ${textClassName}`.trim()}
            >
              <span className="truncate">
                {typeof value === "string" && value ? value : t("toolbar.conditionInput.tag")}
              </span>
              <ArrowUpDown className="size-3.5 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-56 w-56 overflow-y-auto p-1">
            {availableTags.map((tag) => (
              <DropdownMenuItem
                key={tag}
                className={cn("h-8 px-2 text-xs", value === tag && "bg-secondary")}
                onSelect={() => onChange(tag)}
              >
                {tag}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )

    default:
      return (
        <Input
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
          className={`${className} ${textClassName}`.trim()}
          placeholder={valuePlaceholder}
        />
      )
  }
}
