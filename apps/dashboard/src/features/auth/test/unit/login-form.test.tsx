// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const mocked = vi.hoisted(() => ({
  step: "password" as "password" | "code",
  handleCodeSubmit: vi.fn(),
  features: { passwordReset: false, isPasswordResetOff: false },
}))

vi.mock("@/lib/use-auth-features", () => ({
  useAuthFeatures: () => mocked.features,
}))

vi.mock("@/features/auth/components/login-form/use-login-form", async () => {
  const React = await import("react")
  return {
    useLoginForm: () => {
      const [codeValue, setCodeValue] = React.useState("")
      return {
        emailValue: "admin@beech.local",
        passwordValue: "x".repeat(10),
        isPasswordVisible: false,
        emailError: null,
        passwordError: null,
        isLoading: false,
        isFormValid: true,
        handleEmailChange: vi.fn(),
        handlePasswordChange: vi.fn(),
        togglePasswordVisibility: vi.fn(),
        handleSubmit: vi.fn((e: Event) => e.preventDefault()),
        step: mocked.step,
        codeValue,
        codeError: null,
        handleCodeChange: setCodeValue,
        handleCodeSubmit: mocked.handleCodeSubmit,
        startOver: vi.fn(),
      }
    },
  }
})

import { LoginForm } from "@/features/auth/components/login-form/login-form"

describe("LoginForm", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.step = "password"
    mocked.features = { passwordReset: false, isPasswordResetOff: false }
  })

  it("explains a missing reset link only once the server said it cannot send email", () => {
    const { rerender } = render(<LoginForm />)
    expect(screen.queryByText(/The email service is not configured/)).not.toBeInTheDocument()

    mocked.features = { passwordReset: false, isPasswordResetOff: true }
    rerender(<LoginForm />)

    expect(screen.getByText(/The email service is not configured/)).toBeInTheDocument()
  })

  it("renderizza titolo, campi e bottone login abilitato", () => {
    render(<LoginForm />)

    expect(screen.getByText("Welcome back")).toBeInTheDocument()
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
    expect(screen.getByLabelText("Password")).toBeInTheDocument()
    const btn = screen.getByRole("button", { name: /login/i })
    expect(btn).toBeEnabled()
  })

  it("inoltra submit del form", () => {
    render(<LoginForm />)
    const form = screen.getByRole("button", { name: /login/i }).closest("form")
    expect(form).toBeInTheDocument()
    if (!form) throw new Error("Form non trovato")
    fireEvent.submit(form)
  })

  it("after a challenge shows a focused code field and a start over button, and no password field", () => {
    mocked.step = "code"

    render(<LoginForm />)

    expect(screen.getByLabelText("Code")).toHaveFocus()
    expect(screen.getByRole("button", { name: "Start over" })).toBeInTheDocument()
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument()
  })

  it("submits the code step as soon as the sixth digit is entered, without a click", async () => {
    mocked.step = "code"
    render(<LoginForm />)

    await userEvent.setup().keyboard("123456")

    expect(mocked.handleCodeSubmit).toHaveBeenCalledTimes(1)
  })
})
