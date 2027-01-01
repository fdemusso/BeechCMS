// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

"use client"

import * as React from "react"
import { useTranslation } from "react-i18next"
import { epochToMs } from "@/lib/locale"
import { Calendar as CalendarIcon } from '@/components/icons'
import { format, parse, isValid } from "date-fns"

import { Calendar } from "@/components/ui/calendar"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

/**
 * Raw config-style date format used when the caller does not supply one.
 * Matches the server-side default returned by `/settings`.
 */
const DEFAULT_DATE_FORMAT = "DD-MM-YYYY"

// Year range offered by the month/year dropdowns; typing a date outside it still works.
const PICKER_START_MONTH = new Date(1900, 0)
const PICKER_END_MONTH = new Date(new Date().getFullYear() + 100, 11)

// Maps config-style format tokens (DD, YYYY) to date-fns tokens (dd, yyyy).
function getDisplayFormat(configFormat: string | undefined): string {
  if (!configFormat) return "dd-MM-yyyy"
  return configFormat
    .replace(/DD/g, "dd")
    .replace(/YYYY/g, "yyyy")
    .replace(/YY/g, "yy")
}

function formatDate(date: Date | undefined, displayFormat: string) {
  if (!date || !isValid(date)) {
    return ""
  }
  return format(date, displayFormat)
}

function parseInputDate(text: string, displayFormat: string): Date | undefined {
  if (!text.trim()) return undefined
  const parsed = parse(text, displayFormat, new Date())
  return isValid(parsed) ? parsed : undefined
}

const EXPRESSION_MARKER = "{{"

function isDateExpression(externalValue: unknown): externalValue is string {
  return typeof externalValue === "string" && externalValue.includes(EXPRESSION_MARKER)
}

const CALENDAR_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

function parseExternalDate(externalValue: string | number | null | undefined): Date | undefined {
  if (!externalValue) return undefined
  // A bare day is that day here too: `new Date` would read midnight UTC, the day before west of Greenwich.
  const day = typeof externalValue === "string" ? CALENDAR_DAY.exec(externalValue) : null
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
  const rawNum = typeof externalValue === "number" ? externalValue : (typeof externalValue === "string" && !Number.isNaN(Number(externalValue)) && externalValue.trim() !== "" ? Number(externalValue) : Number.NaN)
  const finalVal = !Number.isNaN(rawNum) ? epochToMs(rawNum) : externalValue
  const d = new Date(finalVal)
  return isValid(d) ? d : undefined
}

export function DatePickerInput({
  value: externalValue,
  onChange: externalOnChange,
  placeholder,
  id,
  label,
  dateFormat,
  acceptsExpression = false,
}: {
  value?: string | number | null
  onChange?: (value: string | null) => void
  placeholder?: string
  id?: string
  label?: string
  /** Config-style date format string (e.g. "DD-MM-YYYY"). Caller should read this from useGeneralSettings. Defaults to DEFAULT_DATE_FORMAT when omitted. */
  dateFormat?: string
  /** Also takes a typed date expression (text holding `{{`), kept and emitted as typed; the server checks it. Off by default. */
  acceptsExpression?: boolean
}) {
  const { t } = useTranslation()
  const displayFormat = getDisplayFormat(dateFormat ?? DEFAULT_DATE_FORMAT)
  
  const [open, setOpen] = React.useState(false)
  
  // Initial state logic (internal state uses Date objects)
  const [date, setDate] = React.useState<Date | undefined>(() => parseExternalDate(externalValue))
  const [month, setMonth] = React.useState<Date | undefined>(date)
  
  // Text value used in the input field
  const [textValue, setTextValue] = React.useState(() =>
    acceptsExpression && isDateExpression(externalValue) ? externalValue : formatDate(date, displayFormat)
  )

  const [isFocused, setIsFocused] = React.useState(false)

  // Sync internal state with external value when it changes from outside
  // (guarded render-phase update: converges once the marker matches the inputs)
  const [syncedInputs, setSyncedInputs] = React.useState({ externalValue, isFocused, displayFormat })
  if (
    syncedInputs.externalValue !== externalValue ||
    syncedInputs.isFocused !== isFocused ||
    syncedInputs.displayFormat !== displayFormat
  ) {
    setSyncedInputs({ externalValue, isFocused, displayFormat })
    if (!isFocused) {
      const d = parseExternalDate(externalValue)
      if (acceptsExpression && isDateExpression(externalValue)) {
        setDate(undefined)
        setTextValue(externalValue)
      } else if (!d) {
        setDate(undefined)
        setTextValue("")
      } else {
        setDate(d)
        setMonth(d)
        setTextValue(formatDate(d, displayFormat))
      }
    }
  }

  const notifyChange = (newDate: Date | undefined) => {
    if (!externalOnChange) return
    if (newDate && isValid(newDate)) {
      // Storage format is always YYYY-MM-DD
      const y = newDate.getFullYear()
      const m = String(newDate.getMonth() + 1).padStart(2, "0")
      const d = String(newDate.getDate()).padStart(2, "0")
      externalOnChange(`${y}-${m}-${d}`)
    } else {
      externalOnChange(null)
    }
  }

  const commitValue = (currentText: string) => {
    if (acceptsExpression && currentText.includes(EXPRESSION_MARKER)) {
      const expression = currentText.trim()
      setDate(undefined)
      setTextValue(expression)
      externalOnChange?.(expression)
      return
    }
    const parsedDate = parseInputDate(currentText, displayFormat)
    if (parsedDate) {
      setDate(parsedDate)
      setMonth(parsedDate)
      setTextValue(formatDate(parsedDate, displayFormat))
      notifyChange(parsedDate)
    } else if (currentText.trim() === "") {
      setDate(undefined)
      setTextValue("")
      notifyChange(undefined)
    } else {
      // Revert if invalid
      setTextValue(formatDate(date, displayFormat))
    }
  }

  return (
    <Field className="w-full">
      {label && <FieldLabel htmlFor={id}>{label}</FieldLabel>}
      <InputGroup>
        <InputGroupInput
          id={id}
          value={textValue}
          placeholder={placeholder || displayFormat.toUpperCase()}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            setIsFocused(false)
            commitValue(textValue)
          }}
          onChange={(e) => {
            setTextValue(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commitValue(textValue)
              e.currentTarget.blur()
            }
            if (e.key === "ArrowDown") {
              e.preventDefault()
              setOpen(true)
            }
          }}
        />
        <InputGroupAddon align="inline-end">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <InputGroupButton
                id={`${id}-picker`}
                variant="ghost"
                size="icon-xs"
                aria-label={t("content.editor.selectDate", "Select date")}
              >
                <CalendarIcon />
                <span className="sr-only">{t("content.editor.selectDate", "Select date")}</span>
              </InputGroupButton>
            </PopoverTrigger>
            <PopoverContent
              className="w-auto overflow-hidden p-0"
              align="end"
              alignOffset={-8}
              sideOffset={10}
            >
              <Calendar
                mode="single"
                selected={date}
                month={month}
                onMonthChange={setMonth}
                captionLayout="dropdown"
                startMonth={PICKER_START_MONTH}
                endMonth={PICKER_END_MONTH}
                onSelect={(selectedDate) => {
                  setDate(selectedDate)
                  setTextValue(formatDate(selectedDate, displayFormat))
                  notifyChange(selectedDate)
                  setOpen(false)
                }}
              />
            </PopoverContent>
          </Popover>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  )
}
