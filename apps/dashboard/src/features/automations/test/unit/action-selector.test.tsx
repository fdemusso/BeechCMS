// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const settings = vi.hoisted(() => ({ data: undefined as { features: { email: boolean } } | undefined }))

vi.mock("@/features/settings", () => ({ useGeneralSettings: () => settings }))

import { ActionSelector } from "@/features/automations/components/automation-editor/action-selector"

describe("ActionSelector", () => {
  beforeEach(() => {
    settings.data = { features: { email: true } }
  })

  it("adds a Send email action when the site can send email", async () => {
    const user = userEvent.setup()
    const onAdd = vi.fn()
    render(<ActionSelector onAdd={onAdd} />)

    await user.click(screen.getByRole("button", { name: /Add action/ }))
    await user.click(screen.getByRole("button", { name: "Send email" }))

    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ type: "send_mail" }))
  })

  it("without email keeps Send email in the list, disabled, with the reason and the guide", async () => {
    settings.data = { features: { email: false } }
    const user = userEvent.setup()
    render(<ActionSelector onAdd={vi.fn()} />)

    await user.click(screen.getByRole("button", { name: /Add action/ }))

    expect(screen.getByRole("button", { name: "Send email" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Webhook" })).toBeEnabled()
    expect(screen.getByText(/this site cannot send email/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "How to configure email" })).toBeInTheDocument()
  })
})
