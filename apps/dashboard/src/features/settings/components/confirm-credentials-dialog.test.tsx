// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ApiError } from "@/lib/http/api-error"
import { ConfirmCredentialsDialog, type ConfirmCredentialsDialogProps } from "./confirm-credentials-dialog"

const problem = (type: string) => new ApiError(403, { type: `https://beechcms.dev/problems/${type}` })

describe("ConfirmCredentialsDialog", () => {
  const onSubmit = vi.fn<ConfirmCredentialsDialogProps["onSubmit"]>()
  const onOpenChange = vi.fn<ConfirmCredentialsDialogProps["onOpenChange"]>()

  const dialog = (overrides: Partial<ConfirmCredentialsDialogProps> = {}) => (
    <ConfirmCredentialsDialog
      open
      onOpenChange={onOpenChange}
      title="Confirm it is you"
      description="Enter your credentials."
      submitLabel="Do it"
      codeExpected={false}
      onSubmit={onSubmit}
      {...overrides}
    />
  )

  beforeEach(() => {
    vi.clearAllMocks()
    onSubmit.mockResolvedValue(undefined)
  })

  it("asks only for the password when no code is expected and submits it alone", async () => {
    const user = userEvent.setup()
    render(dialog())
    await user.type(screen.getByLabelText("Current password"), "secret")

    await user.click(screen.getByRole("button", { name: "Do it" }))

    expect(screen.queryByLabelText("Two-factor code")).not.toBeInTheDocument()
    expect(onSubmit).toHaveBeenCalledWith({ password: "secret" })
  })

  it("shows the code field when a code is expected and keeps submit disabled with 5 digits", async () => {
    const user = userEvent.setup()
    render(dialog({ codeExpected: true }))
    await user.type(screen.getByLabelText("Current password"), "secret")

    await user.type(screen.getByLabelText("Two-factor code"), "12345")

    expect(screen.getByRole("button", { name: "Do it" })).toBeDisabled()
  })

  it("enables submit once the sixth digit is in", async () => {
    const user = userEvent.setup()
    render(dialog({ codeExpected: true }))
    await user.type(screen.getByLabelText("Current password"), "secret")

    await user.type(screen.getByLabelText("Two-factor code"), "123456")

    expect(screen.getByRole("button", { name: "Do it" })).toBeEnabled()
  })

  it("reveals the code field on a mfa-code-required rejection and keeps the dialog open", async () => {
    onSubmit.mockRejectedValueOnce(problem("mfa-code-required"))
    const user = userEvent.setup()
    render(dialog())
    await user.type(screen.getByLabelText("Current password"), "secret")

    await user.click(screen.getByRole("button", { name: "Do it" }))

    expect(await screen.findByLabelText("Two-factor code")).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it("clears the code, keeps the password and shows the error on an invalid-credentials rejection", async () => {
    onSubmit.mockRejectedValueOnce(problem("invalid-credentials"))
    const user = userEvent.setup()
    render(dialog({ codeExpected: true }))
    await user.type(screen.getByLabelText("Current password"), "secret")
    await user.type(screen.getByLabelText("Two-factor code"), "123456")

    await user.click(screen.getByRole("button", { name: "Do it" }))

    await vi.waitFor(() => expect(document.getElementById("reauth-error")).not.toBeNull())
    expect(screen.getByLabelText("Two-factor code")).toHaveValue("")
    expect(screen.getByLabelText("Current password")).toHaveValue("secret")
  })

  it("closes the dialog once the submit resolves", async () => {
    const user = userEvent.setup()
    render(dialog())
    await user.type(screen.getByLabelText("Current password"), "secret")

    await user.click(screen.getByRole("button", { name: "Do it" }))

    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("shows empty fields when it is opened again after a close", async () => {
    const user = userEvent.setup()
    const { rerender } = render(dialog())
    await user.type(screen.getByLabelText("Current password"), "secret")
    rerender(dialog({ open: false }))

    rerender(dialog({ open: true }))

    expect(screen.getByLabelText("Current password")).toHaveValue("")
  })
})
