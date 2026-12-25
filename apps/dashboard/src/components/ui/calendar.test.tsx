// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Covers the day / month / year views of the shared Calendar (calendar-caption.tsx). The popover and the typed
// input around it are covered by date-picker-input.test.tsx. Every month is pinned with defaultMonth, never "today".

import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import type { DayPickerProps } from "react-day-picker"
import { Calendar } from "./calendar"

const DECEMBER_2026 = new Date(2026, 11, 1)

// Only the props the tests vary: spreading a Partial of the whole mode union cannot be matched to one DayPicker variant.
type CalendarTestProps = Pick<DayPickerProps, "startMonth" | "endMonth"> & { onSelect?: (date: Date | undefined) => void }

function renderCalendar(props: CalendarTestProps = {}) {
  return render(<Calendar mode="single" defaultMonth={DECEMBER_2026} {...props} />)
}

const captionButton = (name: string) => screen.getByRole("button", { name })

describe("Calendar", () => {
  describe("day view", () => {
    it("names the shown month and year on the caption button", () => {
      renderCalendar()

      expect(captionButton("Choose month and year")).toHaveTextContent("December 2026")
    })

    it("the next-month arrow moves the grid to January 2027", () => {
      renderCalendar()

      fireEvent.click(captionButton("Next month"))

      expect(captionButton("Choose month and year")).toHaveTextContent("January 2027")
    })

    it("disables the next-month arrow at the last month the calendar allows", () => {
      renderCalendar({ endMonth: DECEMBER_2026 })

      expect(captionButton("Next month")).toBeDisabled()
      expect(captionButton("Previous month")).toBeEnabled()
    })

    it("still reports the clicked day through onSelect", () => {
      // Regression guard: the caption and grid are replaced components, and the day buttons must keep selecting.
      const onSelect = vi.fn()
      renderCalendar({ onSelect })

      fireEvent.click(within(screen.getByRole("grid")).getByText("15"))

      expect(onSelect).toHaveBeenCalledTimes(1)
      const picked = onSelect.mock.calls[0][0] as Date
      expect([picked.getFullYear(), picked.getMonth(), picked.getDate()]).toEqual([2026, 11, 15])
    })
  })

  describe("month view", () => {
    it("opens from the caption button on a grid of twelve months, headed by the shown year", () => {
      renderCalendar()

      fireEvent.click(captionButton("Choose month and year"))

      const months = within(screen.getByRole("group", { name: "Months" })).getAllByRole("button")
      expect(months).toHaveLength(12)
      expect(captionButton("Choose year")).toHaveTextContent("2026")
    })

    it("marks the shown month as the selected cell", () => {
      renderCalendar()

      fireEvent.click(captionButton("Choose month and year"))

      expect(screen.getByRole("button", { name: "Dec" })).toHaveAttribute("aria-pressed", "true")
      expect(screen.getByRole("button", { name: "Nov" })).toHaveAttribute("aria-pressed", "false")
    })

    it("picking a month returns to the days of that month", () => {
      renderCalendar()
      fireEvent.click(captionButton("Choose month and year"))

      fireEvent.click(screen.getByRole("button", { name: "Mar" }))

      expect(captionButton("Choose month and year")).toHaveTextContent("March 2026")
      expect(screen.getByRole("grid")).toBeInTheDocument()
    })

    it("the year arrows change the grid year without leaving the view", () => {
      renderCalendar()
      fireEvent.click(captionButton("Choose month and year"))

      fireEvent.click(captionButton("Next year"))

      expect(captionButton("Choose year")).toHaveTextContent("2027")
      expect(screen.getByRole("group", { name: "Months" })).toBeInTheDocument()
    })

    it("picking a month after changing the year lands on that year", () => {
      renderCalendar()
      fireEvent.click(captionButton("Choose month and year"))
      fireEvent.click(captionButton("Next year"))

      fireEvent.click(screen.getByRole("button", { name: "Jan" }))

      expect(captionButton("Choose month and year")).toHaveTextContent("January 2027")
    })

    it("disables the months outside the calendar bounds", () => {
      renderCalendar({ startMonth: new Date(2026, 2, 1), endMonth: new Date(2026, 9, 1) })

      fireEvent.click(captionButton("Choose month and year"))

      expect(screen.getByRole("button", { name: "Feb" })).toBeDisabled()
      expect(screen.getByRole("button", { name: "Mar" })).toBeEnabled()
      expect(screen.getByRole("button", { name: "Oct" })).toBeEnabled()
      expect(screen.getByRole("button", { name: "Nov" })).toBeDisabled()
    })

    it("Escape goes back to the days instead of leaving the calendar", () => {
      // The calendar lives in a popover that closes on Escape; the keydown must stop at the grid.
      const onOuterKeyDown = vi.fn()
      render(
        <div onKeyDown={onOuterKeyDown}>
          <Calendar mode="single" defaultMonth={DECEMBER_2026} />
        </div>,
      )
      fireEvent.click(captionButton("Choose month and year"))

      fireEvent.keyDown(screen.getByRole("group", { name: "Months" }), { key: "Escape" })

      expect(screen.getByRole("grid")).toBeInTheDocument()
      expect(onOuterKeyDown).not.toHaveBeenCalled()
    })
  })

  describe("year view", () => {
    const bounds = { startMonth: new Date(2020, 0, 1), endMonth: new Date(2035, 11, 1) }

    function openYears() {
      fireEvent.click(captionButton("Choose month and year"))
      fireEvent.click(captionButton("Choose year"))
    }

    it("lists every year the calendar allows and nothing outside it", () => {
      renderCalendar(bounds)

      openYears()

      const years = within(screen.getByRole("group", { name: "Years" })).getAllByRole("button")
      expect(years.map((year) => year.textContent)).toEqual(
        Array.from({ length: 16 }, (_, i) => String(2020 + i)),
      )
    })

    it("marks the shown year as the selected cell", () => {
      renderCalendar(bounds)

      openYears()

      expect(screen.getByRole("button", { name: "2026" })).toHaveAttribute("aria-pressed", "true")
      expect(screen.getByRole("button", { name: "2027" })).toHaveAttribute("aria-pressed", "false")
    })

    it("opens with the selected year a row below the top edge and names the years in view on the caption", () => {
      renderCalendar(bounds)

      openYears()

      // 2026 sits on the third row (2026, 2027, 2028 start at 2026); one row of context above puts the top at 2023.
      expect(captionButton("Back to the calendar")).toHaveTextContent("2023 – 2035")
    })

    it("the previous-years arrow jumps four rows up and stops at the first year", () => {
      renderCalendar(bounds)
      openYears()

      fireEvent.click(captionButton("Previous years"))

      expect(captionButton("Back to the calendar")).toHaveTextContent("2020 – 2034")
      expect(captionButton("Previous years")).toBeDisabled()
    })

    it("disables the next-years arrow once the last year is in view", () => {
      renderCalendar(bounds)

      openYears()

      expect(captionButton("Next years")).toBeDisabled()
    })

    it("picking a year continues to the months of that year", () => {
      renderCalendar(bounds)
      openYears()

      fireEvent.click(screen.getByRole("button", { name: "2030" }))

      expect(captionButton("Choose year")).toHaveTextContent("2030")
      fireEvent.click(screen.getByRole("button", { name: "Jun" }))
      expect(captionButton("Choose month and year")).toHaveTextContent("June 2030")
    })

    it("the caption button returns to the days without changing the month", () => {
      renderCalendar(bounds)
      openYears()

      fireEvent.click(captionButton("Back to the calendar"))

      expect(captionButton("Choose month and year")).toHaveTextContent("December 2026")
    })
  })
})
