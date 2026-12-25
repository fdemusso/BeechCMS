// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import i18n from "i18next"
import { ApiError } from "@/lib/http/api-error"
import { SetupPage } from "@/pages/setup/SetupPage"

const mocked = vi.hoisted(() => ({ status: vi.fn(), create: vi.fn() }))

vi.mock("@/lib/rpc", () => ({
  rpc: { auth: { setup: { $get: mocked.status, $post: mocked.create } } },
}))

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ recheckSetup: vi.fn() }),
}))

function setupStatus(setupToken: "not-required" | "required" | "not-configured") {
  mocked.status.mockResolvedValue({
    json: async () => ({
      needsSetup: true,
      environment: { isDeveloper: false, setupToken, services: { mail: false, qstash: false } },
    }),
  })
}

function renderPage() {
  return render(
    <MemoryRouter>
      <SetupPage />
    </MemoryRouter>
  )
}

async function completeWizard(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Next" }))
  await user.type(screen.getByLabelText("Email"), "ada@beech.local")
  await user.type(screen.getByLabelText("Password"), "a-valid-password")
  await user.type(screen.getByLabelText("Confirm password"), "a-valid-password")
  await user.click(screen.getByRole("button", { name: "Next" }))
  await user.type(screen.getByLabelText("Company name"), "Acme")
  await user.type(screen.getByLabelText("Company website"), "https://acme.test")
  await user.click(screen.getByRole("button", { name: "Complete setup" }))
}

describe("SetupPage — setup token", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage("en")
    window.history.replaceState(null, "", "/admin/setup")
  })

  it("takes the token from the URL fragment, removes it from the address and sends it as a header", async () => {
    window.history.replaceState(null, "", "/admin/setup#token=operator-token")
    setupStatus("required")
    mocked.create.mockResolvedValueOnce({ json: async () => ({ success: true }) })
    const user = userEvent.setup()
    renderPage()
    expect(window.location.href).not.toContain("operator-token")

    await completeWizard(user)

    expect(mocked.create).toHaveBeenCalledWith(expect.anything(), { headers: { "X-Setup-Token": "operator-token" } })
  })

  it("asks for the token when the link carried none, and will not advance without it", async () => {
    setupStatus("required")
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole("button", { name: "Next" }))
    await screen.findByLabelText("Setup token")

    await user.click(screen.getByRole("button", { name: "Next" }))

    expect(screen.getByText("Enter the setup token.")).toBeInTheDocument()
    expect(screen.queryByLabelText("Company name")).not.toBeInTheDocument()
  })

  it("a refused token brings the operator back to the field with the reason", async () => {
    window.history.replaceState(null, "", "/admin/setup#token=stale-token")
    setupStatus("required")
    mocked.create.mockRejectedValueOnce(
      new ApiError(403, { type: "https://beechcms.dev/problems/setup-token-invalid", title: "Invalid setup token" }),
    )
    const user = userEvent.setup()
    renderPage()

    await completeWizard(user)

    expect(await screen.findByText("The setup token is wrong.")).toBeInTheDocument()
    expect(screen.getByLabelText("Setup token")).toHaveValue("stale-token")
  })

  it("a deployment without the secret explains why setup is locked", async () => {
    setupStatus("not-configured")

    renderPage()

    expect(await screen.findByRole("alert")).toHaveTextContent("wrangler secret put SETUP_TOKEN")
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
  })
})
