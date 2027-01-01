// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ApiError } from "@/lib/http/api-error"

const mocked = vi.hoisted(() => ({ confirmEmailChange: vi.fn(), refreshToken: vi.fn(), setToken: vi.fn() }))
vi.mock("../api/settings.api", () => ({ settingsApi: { confirmEmailChange: mocked.confirmEmailChange } }))
vi.mock("@/lib/api", () => ({ refreshToken: mocked.refreshToken }))
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ setToken: mocked.setToken }) }))

import { ConfirmEmailPage } from "./confirm-email-page"

function renderPage(search = "?token=link-token") {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/confirm-email${search}`]}>
        <ConfirmEmailPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const confirm = () => fireEvent.click(screen.getByRole("button", { name: "Confirm email" }))

describe("ConfirmEmailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.confirmEmailChange.mockResolvedValue("new@example.com")
    mocked.refreshToken.mockResolvedValue("fresh-access-token")
  })

  it("uses the link only after a click, then says the new email and renews the access token", async () => {
    renderPage()
    expect(mocked.confirmEmailChange).not.toHaveBeenCalled()

    confirm()

    expect(await screen.findByRole("heading", { name: "Email changed" })).toBeInTheDocument()
    expect(screen.getByText(/new@example\.com/)).toBeInTheDocument()
    expect(mocked.confirmEmailChange.mock.calls[0][0]).toBe("link-token")
    await waitFor(() => expect(mocked.setToken).toHaveBeenCalledWith("fresh-access-token"))
  })

  it("still reports the change when the access token cannot be renewed", async () => {
    mocked.refreshToken.mockRejectedValue(new TypeError("Failed to fetch"))
    renderPage()

    confirm()

    expect(await screen.findByRole("heading", { name: "Email changed" })).toBeInTheDocument()
    expect(mocked.setToken).not.toHaveBeenCalled()
  })

  it("says the link is invalid when the server refuses it, with no button to retry", async () => {
    mocked.confirmEmailChange.mockRejectedValue(new ApiError(400, { type: "email-change-invalid" }))
    renderPage()

    confirm()

    expect(await screen.findByRole("heading", { name: "Invalid link" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Confirm email" })).not.toBeInTheDocument()
  })

  it("keeps the button after a failure that is not about the link", async () => {
    mocked.confirmEmailChange.mockRejectedValue(new TypeError("Failed to fetch"))
    renderPage()

    confirm()

    expect(await screen.findByRole("alert")).toHaveTextContent("The email could not be changed. Try again.")
    expect(screen.getByRole("button", { name: "Confirm email" })).toBeEnabled()
  })

  it("without a token says the link is invalid", () => {
    renderPage("")

    expect(screen.getByRole("heading", { name: "Invalid link" })).toBeInTheDocument()
  })
})
