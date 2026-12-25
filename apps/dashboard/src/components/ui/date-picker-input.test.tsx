// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { DatePickerInput } from "./date-picker-input"

describe("DatePickerInput", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("keeps a stored day west of Greenwich, also when the box is left untouched", () => {
    vi.stubEnv("TZ", "America/New_York")
    const onChange = vi.fn()
    render(<DatePickerInput id="when" value="2026-12-08" onChange={onChange} />)
    const input = screen.getByRole("textbox")

    fireEvent.focus(input)
    fireEvent.blur(input)

    expect(input).toHaveValue("08-12-2026")
    expect(onChange).toHaveBeenCalledWith("2026-12-08")
  })

  it("shows a stored date expression as written when acceptsExpression is set", () => {
    render(<DatePickerInput id="when" value="{{today+7}}" onChange={vi.fn()} acceptsExpression />)

    expect(screen.getByRole("textbox")).toHaveValue("{{today+7}}")
  })

  it("emits a typed expression unchanged on blur when acceptsExpression is set", () => {
    const onChange = vi.fn()
    render(<DatePickerInput id="when" value={null} onChange={onChange} acceptsExpression />)
    const input = screen.getByRole("textbox")

    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "{{today-3}}" } })
    fireEvent.blur(input)

    expect(onChange).toHaveBeenCalledWith("{{today-3}}")
  })

  it("reverts typed text that is not a date when acceptsExpression is not set", () => {
    // Regression guard for the automations and filter callers, which must never receive free text.
    const onChange = vi.fn()
    render(<DatePickerInput id="when" value={null} onChange={onChange} />)
    const input = screen.getByRole("textbox")

    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "{{today+7}}" } })
    fireEvent.blur(input)

    expect(onChange).not.toHaveBeenCalled()
    expect(input).toHaveValue("")
  })

  it("emits the day picked after choosing its year and month from the calendar", () => {
    // Local noon keeps the stored date stable in any timezone; the picker opens on the month of this value.
    const onChange = vi.fn()
    render(<DatePickerInput id="when" value="2026-12-08T12:00:00" onChange={onChange} />)
    fireEvent.click(screen.getByRole("button", { name: "Select a date" }))
    fireEvent.click(screen.getByRole("button", { name: "Choose month and year" }))
    fireEvent.click(screen.getByRole("button", { name: "Choose year" }))
    fireEvent.click(screen.getByRole("button", { name: "2030" }))
    fireEvent.click(screen.getByRole("button", { name: "Jun" }))

    fireEvent.click(within(screen.getByRole("grid")).getByText("20"))

    expect(onChange).toHaveBeenCalledWith("2030-06-20")
  })
})
