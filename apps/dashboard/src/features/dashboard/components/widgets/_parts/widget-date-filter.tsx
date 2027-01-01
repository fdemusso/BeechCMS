// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Calendar as CalendarRange } from '@/components/icons'
import type { DateRange as DayPickerRange } from "react-day-picker"
import { isDateRange, type WidgetWindow } from "@beechcms/widget-sdk"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { pickedRange, resolvePreset, WINDOW_PRESETS } from "../../../lib/window-presets"

export interface WidgetDateFilterProps {
  value: WidgetWindow
  onChange: (next: WidgetWindow) => void
  className?: string
}

/** Compact popover control letting the operator pin a chart widget to a date reference (preset or custom range). */
export function WidgetDateFilter({ value, onChange, className }: WidgetDateFilterProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<DayPickerRange | undefined>(undefined)
  const activePreset = resolvePreset(value, new Date())

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      setPending(isDateRange(value) ? { from: new Date(value.from * 1000), to: new Date(value.to * 1000) } : undefined)
      return
    }
    // Closing: commit a pending custom selection. A single picked day
    // becomes a one-day range; a from/to pair becomes that range.
    if (pending?.from) onChange(pickedRange(pending.from, pending.to))
    setPending(undefined)
  }

  const label = t(`dashboard.widgets.dateFilter.presets.${activePreset}`)

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn("text-muted-foreground", className)}
          title={label}
          aria-label={t("dashboard.widgets.dateFilter.label")}
        >
          <CalendarRange className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={16} className="w-auto p-2">
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-1">
            {WINDOW_PRESETS.map((preset) => (
              <Button
                key={preset.key}
                variant={activePreset === preset.key ? "secondary" : "ghost"}
                size="sm"
                className="justify-start"
                onClick={() => {
                  onChange(preset.toWindow(new Date()))
                  setPending(undefined)
                  setOpen(false)
                }}
              >
                {t(`dashboard.widgets.dateFilter.presets.${preset.key}`)}
              </Button>
            ))}
          </div>
          <div className="border-t pt-2">
            <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">
              {t("dashboard.widgets.dateFilter.presets.custom")}
            </p>
            <Calendar
              mode="range"
              selected={pending}
              onSelect={(range) => setPending(range)}
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
