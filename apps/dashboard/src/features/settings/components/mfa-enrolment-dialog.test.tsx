// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ApiError } from "@/lib/http/api-error"

const mocked = vi.hoisted(() => ({ confirm: vi.fn(), reauth: vi.fn() }))

vi.mock("../hooks/use-settings", () => ({
  useConfirmMfaEnrolment: () => ({ mutateAsync: mocked.confirm, isPending: false }),
  useReauth: () => ({ mutateAsync: mocked.reauth, isPending: false }),
}))

import { MfaEnrolmentDialog } from "./mfa-enrolment-dialog"

const enrolment = { secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/Beech:ada?secret=JBSWY3DPEHPK3PXP" }
const problem = (type: string) => new ApiError(403, { type: `https://beechcms.dev/problems/${type}` })

describe("MfaEnrolmentDialog", () => {
  const onOpenChange = vi.fn()
  const onActivated = vi.fn()

  const renderDialog = () =>
    render(<MfaEnrolmentDialog open onOpenChange={onOpenChange} enrolment={enrolment} onActivated={onActivated} />)

  beforeEach(() => {
    vi.clearAllMocks()
    mocked.confirm.mockResolvedValue(undefined)
    mocked.reauth.mockResolvedValue(undefined)
  })

  it("shows the QR code, the read-only secret and a link that opens an authenticator", () => {
    renderDialog()

    const secret = screen.getByLabelText("Setup key")
    const link = screen.getByRole("link", { name: "Open in an authenticator app on this device" })

    expect(screen.getByRole("img", { name: "QR code for your authenticator app" })).toBeInTheDocument()
    expect(secret).toHaveValue(enrolment.secret)
    expect(secret).toHaveAttribute("readonly")
    expect(link).toHaveAttribute("href", enrolment.otpauthUri)
  })

  it("activates with the typed code, then reports the activation and closes", async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.type(screen.getByLabelText("Code from the app"), "123456")

    await user.click(screen.getByRole("button", { name: "Activate" }))

    expect(mocked.confirm).toHaveBeenCalledWith("123456")
    expect(onActivated).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("asks for the password on reauth-required, then retries the confirm once with the same code", async () => {
    mocked.confirm.mockRejectedValueOnce(problem("reauth-required"))
    const user = userEvent.setup()
    renderDialog()
    await user.type(screen.getByLabelText("Code from the app"), "123456")
    await user.click(screen.getByRole("button", { name: "Activate" }))
    const credentials = await screen.findByRole("dialog", { name: "Confirm it is you" })
    await user.type(within(credentials).getByLabelText("Current password"), "secret")

    await user.click(within(credentials).getByRole("button", { name: "Confirm" }))

    expect(mocked.reauth).toHaveBeenCalledWith({ password: "secret" })
    expect(mocked.confirm).toHaveBeenCalledTimes(2)
    expect(mocked.confirm).toHaveBeenLastCalledWith("123456")
    expect(onActivated).toHaveBeenCalledTimes(1)
  })

  it("clears the code and keeps the dialog open on a mfa-invalid-code rejection", async () => {
    mocked.confirm.mockRejectedValueOnce(problem("mfa-invalid-code"))
    const user = userEvent.setup()
    renderDialog()
    await user.type(screen.getByLabelText("Code from the app"), "123456")

    await user.click(screen.getByRole("button", { name: "Activate" }))

    await vi.waitFor(() => expect(document.getElementById("mfa-code-error")).not.toBeNull())
    expect(screen.getByLabelText("Code from the app")).toHaveValue("")
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(onActivated).not.toHaveBeenCalled()
  })
})
