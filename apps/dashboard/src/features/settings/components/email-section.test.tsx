// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ApiError } from "@/lib/http/api-error"

const api = vi.hoisted(() => ({
  getProfile: vi.fn(),
  getMfaStatus: vi.fn(),
  getGeneralSettings: vi.fn(),
  getPendingEmailChange: vi.fn(),
  requestEmailChange: vi.fn(),
  cancelEmailChange: vi.fn(),
}))
vi.mock("../api/settings.api", () => ({ settingsApi: api }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { EmailSection } from "./email-section"

const PENDING = { newEmail: "new@example.com", expiresAt: new Date(2027, 0, 1, 18, 30).getTime() / 1000 }

function renderSection() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <EmailSection />
    </QueryClientProvider>,
  )
}

function askFor(address: string) {
  fireEvent.change(screen.getByLabelText("New email"), { target: { value: address } })
  fireEvent.click(screen.getByRole("button", { name: "Send confirmation link" }))
}

describe("EmailSection", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.getMfaStatus.mockResolvedValue("none")
    api.getGeneralSettings.mockResolvedValue({ features: { email: true } })
    api.getPendingEmailChange.mockResolvedValue(null)
    api.requestEmailChange.mockResolvedValue(undefined)
    api.cancelEmailChange.mockResolvedValue(undefined)
  })

  it("asks for the password in a popup when the server wants it, then sends the same address with it", async () => {
    api.requestEmailChange.mockRejectedValueOnce(new ApiError(403, { type: "reauth-required" }))
    renderSection()
    askFor(" new@example.com ")
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText("Current password"), { target: { value: "my-password-1" } })

    fireEvent.click(within(dialog).getByRole("button", { name: "Send confirmation link" }))

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(api.requestEmailChange.mock.calls.map(([payload]) => payload)).toEqual([
      { newEmail: "new@example.com" },
      { newEmail: "new@example.com", currentPassword: "my-password-1", mfaCode: undefined },
    ])
    expect(screen.getByLabelText("New email")).toHaveValue("")
  })

  it("asks for the two-factor code with the password when two-factor is on", async () => {
    api.getMfaStatus.mockResolvedValue("active")
    api.requestEmailChange.mockRejectedValueOnce(new ApiError(403, { type: "reauth-required" }))
    renderSection()
    await waitFor(() => expect(api.getMfaStatus).toHaveBeenCalled())

    askFor("new@example.com")

    expect(within(await screen.findByRole("dialog")).getByLabelText("Two-factor code")).toBeInTheDocument()
  })

  it("shows an invalid address next to the field and sends nothing", () => {
    renderSection()

    askFor("new@example..com")

    expect(screen.getByRole("alert")).toHaveTextContent("This email is not valid.")
    expect(screen.getByLabelText("New email")).toHaveAttribute("aria-invalid", "true")
    expect(api.requestEmailChange).not.toHaveBeenCalled()
  })

  it.each([
    ["email-unchanged", 400, "This is already your email."],
    ["session-required", 403, "Sign in again to continue."],
    ["something-else", 500, "The email could not be changed. Try again."],
  ])("shows the %s refusal next to the field, without the popup", async (type, status, message) => {
    api.requestEmailChange.mockRejectedValueOnce(new ApiError(status, { type }))
    renderSection()

    askFor("new@example.com")

    expect(await screen.findByRole("alert")).toHaveTextContent(message)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("says which address is waiting and until when, and cancels the request", async () => {
    api.getPendingEmailChange.mockResolvedValueOnce(PENDING)
    renderSection()
    const notice = await screen.findByRole("status")
    expect(notice).toHaveTextContent("new@example.com")
    expect(notice).toHaveTextContent("6:30")

    fireEvent.click(within(notice).getByRole("button", { name: "Cancel request" }))

    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument())
    expect(api.cancelEmailChange).toHaveBeenCalledTimes(1)
  })

  it("on a site without email the form is off and the reason links to the guide", async () => {
    api.getGeneralSettings.mockResolvedValue({ features: { email: false } })
    renderSection()

    const notice = await screen.findByRole("note")

    expect(notice).toHaveTextContent("The email cannot be changed on this site")
    expect(within(notice).getByRole("link", { name: "How to configure email" })).toBeInTheDocument()
    expect(screen.getByLabelText("New email")).toBeDisabled()
    expect(screen.getByRole("button", { name: "Send confirmation link" })).toBeDisabled()
  })
})
