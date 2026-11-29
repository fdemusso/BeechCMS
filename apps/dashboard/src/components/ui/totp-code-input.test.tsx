// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { TotpCodeInput, type TotpCodeInputProps } from "./totp-code-input"

/** The parent owns the value, as every real caller does. */
function Harness(props: Partial<TotpCodeInputProps>) {
  const [value, setValue] = useState("")
  return (
    <>
      <label htmlFor="code">Code</label>
      <TotpCodeInput
        id="code"
        value={value}
        onChange={(next) => {
          setValue(next)
          props.onChange?.(next)
        }}
        onComplete={props.onComplete}
        invalid={props.invalid}
        autoFocus={props.autoFocus}
      />
    </>
  )
}

describe("TotpCodeInput", () => {
  it("passes only digits to onChange when letters are typed", async () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)

    await userEvent.setup().type(screen.getByLabelText("Code"), "12a4")

    expect(onChange).toHaveBeenLastCalledWith("124")
  })

  it("accepts a pasted code with a dash and completes once", async () => {
    const onChange = vi.fn()
    const onComplete = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} onComplete={onComplete} />)
    await user.click(screen.getByLabelText("Code"))

    await user.paste("123-456")

    expect(onChange).toHaveBeenLastCalledWith("123456")
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(onComplete).toHaveBeenCalledWith("123456")
  })

  it("takes a code a password manager fills by assigning the value, and completes once", async () => {
    const onChange = vi.fn()
    const onComplete = vi.fn()
    render(<Harness onChange={onChange} onComplete={onComplete} />)
    const input = screen.getByLabelText<HTMLInputElement>("Code")

    // What an autofill does: a plain `input.value = ...`, then the events. React does not take this as a change.
    input.value = "123456"
    fireEvent.input(input)
    fireEvent.change(input)

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("123456"))
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(onComplete).toHaveBeenCalledWith("123456")
  })

  it("flags the labelled input as invalid", () => {
    render(<Harness invalid />)

    const input = screen.getByLabelText("Code")

    expect(input).toHaveAttribute("aria-invalid", "true")
  })

  it("takes the focus on mount when autoFocus is set", () => {
    render(<Harness autoFocus />)

    const input = screen.getByLabelText("Code")

    expect(input).toHaveFocus()
  })
})
