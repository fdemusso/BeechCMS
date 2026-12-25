import * as React from "react"
import { useDayPicker, type MonthCaption, type MonthGrid } from "react-day-picker"
import { useTranslation } from "react-i18next"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  ChevronLeft as ChevronLeftIcon,
  ChevronRight as ChevronRightIcon,
} from "@/components/icons"

// The caption steps through three views: days (the DayPicker grid), a grid of months, a grid of years.
// DayPicker's own caption has no such view, so the caption and the grid are replaced and share this state.
type CalendarView = "days" | "months" | "years"

// The years grid scrolls; the arrows jump one screenful of four rows.
const YEARS_PER_ROW = 3
const YEARS_PER_JUMP = 12
const YEARS_VISIBLE = 15

interface CalendarViewState {
  view: CalendarView
  setView: (view: CalendarView) => void
  /** Year shown by the months grid, and the block anchor of the years grid. */
  cursorYear: number
  setCursorYear: (year: number) => void
}

const CalendarViewContext = React.createContext<CalendarViewState | null>(null)

function CalendarViewProvider({ children }: { children: React.ReactNode }) {
  const [view, setView] = React.useState<CalendarView>("days")
  const [cursorYear, setCursorYear] = React.useState(() => new Date().getFullYear())
  const value = React.useMemo(
    () => ({ view, setView, cursorYear, setCursorYear }),
    [view, cursorYear],
  )
  return <CalendarViewContext.Provider value={value}>{children}</CalendarViewContext.Provider>
}

function useCalendarView() {
  const state = React.useContext(CalendarViewContext)
  if (!state) throw new Error("Calendar caption used outside of <Calendar>")
  return state
}

/** Months since year 0, so two month-starts compare with plain arithmetic. */
const monthIndex = (date: Date) => date.getFullYear() * 12 + date.getMonth()

/** Years the scrollable grid offers: the calendar bounds, or a century around today when it has none. */
function yearBounds(startMonth: Date | undefined, endMonth: Date | undefined) {
  const thisYear = new Date().getFullYear()
  return { first: startMonth?.getFullYear() ?? thisYear - 100, last: endMonth?.getFullYear() ?? thisYear + 100 }
}

function CalendarCaption({ calendarMonth }: React.ComponentProps<typeof MonthCaption>) {
  const { t } = useTranslation()
  const { goToMonth, previousMonth, nextMonth, dayPickerProps } = useDayPicker()
  const { view, setView, cursorYear, setCursorYear } = useCalendarView()
  const localeCode = dayPickerProps.locale?.code
  const startMonth = dayPickerProps.startMonth
  const endMonth = dayPickerProps.endMonth
  const shown = calendarMonth.date

  const { first, last } = yearBounds(startMonth, endMonth)
  const top = Math.min(Math.max(cursorYear, first), last)

  let label: string
  let labelAria: string
  let prevAria: string
  let nextAria: string
  let prevDisabled: boolean
  let nextDisabled: boolean
  let onPrev: () => void
  let onNext: () => void
  let onLabel: () => void

  if (view === "days") {
    label = new Intl.DateTimeFormat(localeCode, { month: "long", year: "numeric" }).format(shown)
    labelAria = t("calendar.chooseMonthYear", "Choose month and year")
    prevAria = t("calendar.previousMonth", "Previous month")
    nextAria = t("calendar.nextMonth", "Next month")
    prevDisabled = !previousMonth
    nextDisabled = !nextMonth
    onPrev = () => previousMonth && goToMonth(previousMonth)
    onNext = () => nextMonth && goToMonth(nextMonth)
    onLabel = () => {
      setCursorYear(shown.getFullYear())
      setView("months")
    }
  } else if (view === "months") {
    label = String(cursorYear)
    labelAria = t("calendar.chooseYear", "Choose year")
    prevAria = t("calendar.previousYear", "Previous year")
    nextAria = t("calendar.nextYear", "Next year")
    prevDisabled = !!startMonth && cursorYear <= startMonth.getFullYear()
    nextDisabled = !!endMonth && cursorYear >= endMonth.getFullYear()
    onPrev = () => setCursorYear(cursorYear - 1)
    onNext = () => setCursorYear(cursorYear + 1)
    onLabel = () => setView("years")
  } else {
    label = `${top} – ${Math.min(top + YEARS_VISIBLE - 1, last)}`
    labelAria = t("calendar.backToCalendar", "Back to the calendar")
    prevAria = t("calendar.previousYears", "Previous years")
    nextAria = t("calendar.nextYears", "Next years")
    prevDisabled = top <= first
    nextDisabled = top + YEARS_VISIBLE > last
    onPrev = () => setCursorYear(Math.max(top - YEARS_PER_JUMP, first))
    onNext = () => setCursorYear(Math.min(top + YEARS_PER_JUMP, last))
    onLabel = () => setView("days")
  }

  return (
    <div data-slot="calendar-caption" className="flex h-(--cell-size) w-full items-center justify-between gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-(--cell-size) p-0 select-none"
        aria-label={prevAria}
        disabled={prevDisabled}
        onClick={onPrev}
      >
        <ChevronLeftIcon className="size-4 rtl:rotate-180" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="cursor-pointer text-sm font-medium capitalize select-none"
        aria-label={labelAria}
        onClick={onLabel}
      >
        {label}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-(--cell-size) p-0 select-none"
        aria-label={nextAria}
        disabled={nextDisabled}
        onClick={onNext}
      >
        <ChevronRightIcon className="size-4 rtl:rotate-180" />
      </Button>
    </div>
  )
}

/** One cell of the months or years grid. Selected and today follow the day cells of the calendar. */
function PickerCell({
  selected,
  current,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { selected: boolean; current: boolean }) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-pressed={selected}
      data-selected={selected}
      className={cn(
        "h-14 w-full rounded-(--cell-radius) font-normal capitalize",
        current && !selected && "bg-muted text-foreground",
        selected && "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground",
        className,
      )}
      {...props}
    />
  )
}

function CalendarMonthGrid(tableProps: React.ComponentProps<typeof MonthGrid>) {
  const { t } = useTranslation()
  // DayPicker passes no calendarMonth to the grid, unlike the caption.
  const { goToMonth, months, dayPickerProps } = useDayPicker()
  const { view, setView, cursorYear, setCursorYear } = useCalendarView()

  if (view === "days") return <table {...tableProps} />

  const localeCode = dayPickerProps.locale?.code
  const startMonth = dayPickerProps.startMonth
  const endMonth = dayPickerProps.endMonth
  const shown = months[0]?.date ?? new Date()
  const now = new Date()
  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return
    // Back to the days instead of closing the popover around the calendar.
    event.stopPropagation()
    setView("days")
  }

  if (view === "months") {
    const monthName = new Intl.DateTimeFormat(localeCode, { month: "short" })
    return (
      <div
        role="group"
        aria-label={t("calendar.months", "Months")}
        className="grid grid-cols-3 gap-1.5"
        onKeyDown={handleKeyDown}
      >
        {Array.from({ length: 12 }, (_, month) => {
          const date = new Date(cursorYear, month, 1)
          const disabled =
            (!!startMonth && monthIndex(date) < monthIndex(startMonth)) ||
            (!!endMonth && monthIndex(date) > monthIndex(endMonth))
          return (
            <PickerCell
              key={month}
              selected={monthIndex(date) === monthIndex(shown)}
              current={monthIndex(date) === monthIndex(now)}
              disabled={disabled}
              onClick={() => {
                goToMonth(date)
                setView("days")
              }}
            >
              {monthName.format(date)}
            </PickerCell>
          )
        })}
      </div>
    )
  }

  return (
    <YearsList
      first={yearBounds(startMonth, endMonth).first}
      last={yearBounds(startMonth, endMonth).last}
      selectedYear={shown.getFullYear()}
      currentYear={now.getFullYear()}
      onKeyDown={handleKeyDown}
      onPick={(year) => {
        // A year is half a date: continue to its months.
        setCursorYear(year)
        setView("months")
      }}
    />
  )
}

/**
 * Every selectable year in one scrolling grid. `cursorYear` is the first year in view: the arrows move it and the
 * scroll position follows, and scrolling by hand moves it back, so the caption always names what is on screen.
 */
function YearsList({
  first,
  last,
  selectedYear,
  currentYear,
  onPick,
  onKeyDown,
}: {
  first: number
  last: number
  selectedYear: number
  currentYear: number
  onPick: (year: number) => void
  onKeyDown: React.KeyboardEventHandler
}) {
  const { t } = useTranslation()
  const { cursorYear, setCursorYear } = useCalendarView()
  // The viewport is what scrolls; the grid inside it holds the cells whose offsets give the row height.
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const gridRef = React.useRef<HTMLDivElement>(null)
  const years = React.useMemo(() => Array.from({ length: last - first + 1 }, (_, i) => first + i), [first, last])

  const rowHeight = () => {
    const cells = gridRef.current?.children
    return cells && cells.length > YEARS_PER_ROW
      ? (cells[YEARS_PER_ROW] as HTMLElement).offsetTop - (cells[0] as HTMLElement).offsetTop
      : 0
  }
  const rowOf = (year: number) => Math.floor((Math.min(Math.max(year, first), last) - first) / YEARS_PER_ROW)

  // Put the cursor row at the top; skipped when the scroll already shows it, which keeps hand scrolling smooth.
  React.useLayoutEffect(() => {
    const el = scrollRef.current
    const height = rowHeight()
    if (!el || !height || Math.round(el.scrollTop / height) === rowOf(cursorYear)) return
    el.scrollTop = rowOf(cursorYear) * height
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursorYear])

  // On opening, centre the selected year instead of pinning it to the top edge.
  React.useLayoutEffect(() => {
    setCursorYear(first + Math.max(rowOf(selectedYear) - 1, 0) * YEARS_PER_ROW)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleScroll = () => {
    const el = scrollRef.current
    const height = rowHeight()
    if (!el || !height) return
    const topYear = first + Math.round(el.scrollTop / height) * YEARS_PER_ROW
    if (topYear !== cursorYear) setCursorYear(topYear)
  }

  return (
    <ScrollArea
      className="h-60"
      viewportProps={{
        ref: scrollRef,
        role: "group",
        tabIndex: 0,
        "aria-label": t("calendar.years", "Years"),
        onScroll: handleScroll,
        onKeyDown,
      }}
    >
      <div ref={gridRef} className="grid w-full grid-cols-3 content-start gap-1.5">
        {years.map((year) => (
          <PickerCell
            key={year}
            selected={year === selectedYear}
            current={year === currentYear}
            className="h-10"
            onClick={() => onPick(year)}
          >
            {year}
          </PickerCell>
        ))}
      </div>
    </ScrollArea>
  )
}

export { CalendarViewProvider, CalendarCaption, CalendarMonthGrid }
