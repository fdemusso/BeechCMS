// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ApiError } from "@/lib/http/api-error"

const mocked = vi.hoisted(() => ({
  status: "none" as "none" | "pending" | "active",
  start: vi.fn(),
  disable: vi.fn(),
}))

vi.mock("../hooks/use-settings", () => ({
  useMfaStatus: () => ({ data: mocked.status, isLoading: false }),
  useStartMfaEnrolment: () => ({ mutateAsync: mocked.start, isPending: false }),
  useDisableMfa: () => ({ mutateAsync: mocked.disable, isPending: false }),
  useConfirmMfaEnrolment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useReauth: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

import { TwoFactorSection } from "./two-factor-section"

const firstEnrolment = { secret: "FIRSTSECRET234567", otpauthUri: "otpauth://totp/Beech:ada?secret=FIRSTSECRET234567" }
const secondEnrolment = { secret: "SECONDSECRET23456", otpauthUri: "otpauth://totp/Beech:ada?secret=SECONDSECRET23456" }

describe("TwoFactorSection", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.status = "none"
    mocked.start.mockResolvedValue(firstEnrolment)
    mocked.disable.mockResolvedValue(undefined)
  })

  it.each([
    { status: "none", button: "Set up" },
    { status: "pending", button: "Set up" },
    { status: "active", button: "Turn off" },
  ] as const)("offers $button when the status is $status", ({ status, button }) => {
    mocked.status = status

    render(<TwoFactorSection />)

    expect(screen.getByRole("button", { name: button })).toBeInTheDocument()
  })

  it.each([
    { status: "none", dots: 0 },
    { status: "pending", dots: 0 },
    { status: "active", dots: 1 },
  ] as const)("shows $dots status dot beside the label when the status is $status", ({ status, dots }) => {
    mocked.status = status

    render(<TwoFactorSection />)

    expect(screen.queryAllByTestId("two-factor-status-dot")).toHaveLength(dots)
  })

  it("starts an enrolment on Set up and opens the dialog with the returned secret", async () => {
    const user = userEvent.setup()
    render(<TwoFactorSection />)

    await user.click(screen.getByRole("button", { name: "Set up" }))

    expect(mocked.start).toHaveBeenCalledTimes(1)
    expect(await screen.findByLabelText("Setup key")).toHaveValue(firstEnrolment.secret)
  })

  it("shows the refusal in the row and opens no dialog when the server is not configured", async () => {
    mocked.start.mockRejectedValueOnce(new ApiError(409, { type: "https://beechcms.dev/problems/mfa-not-configured" }))
    const user = userEvent.setup()
    render(<TwoFactorSection />)

    await user.click(screen.getByRole("button", { name: "Set up" }))

    await vi.waitFor(() => expect(document.getElementById("two-factor-error")).not.toBeNull())
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("turns off with the password and the code from the credentials dialog", async () => {
    mocked.status = "active"
    const user = userEvent.setup()
    render(<TwoFactorSection />)
    await user.click(screen.getByRole("button", { name: "Turn off" }))
    await user.type(await screen.findByLabelText("Current password"), "secret")
    await user.type(screen.getByLabelText("Two-factor code"), "123456")

    await user.click(screen.getAllByRole("button", { name: "Turn off" }).at(-1)!)

    expect(mocked.disable).toHaveBeenCalledWith({ password: "secret", code: "123456" })
  })

  it("starts a fresh enrolment after the dialog was closed and never shows the old secret again", async () => {
    mocked.start.mockResolvedValueOnce(firstEnrolment).mockResolvedValueOnce(secondEnrolment)
    const user = userEvent.setup()
    render(<TwoFactorSection />)
    await user.click(screen.getByRole("button", { name: "Set up" }))
    await user.click(await screen.findByRole("button", { name: "Cancel" }))

    await user.click(screen.getByRole("button", { name: "Set up" }))

    expect(await screen.findByLabelText("Setup key")).toHaveValue(secondEnrolment.secret)
    expect(mocked.start).toHaveBeenCalledTimes(2)
    expect(screen.queryByDisplayValue(firstEnrolment.secret)).not.toBeInTheDocument()
  })
})
