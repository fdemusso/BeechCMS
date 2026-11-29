// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ApiError } from "@/lib/http/api-error"
import { MfaCodeDialog } from "./mfa-code-dialog"

function renderDialog(onSubmit: (code: string) => Promise<void>) {
  const onOpenChange = vi.fn()
  render(
    <MfaCodeDialog open onOpenChange={onOpenChange} title="Confirm" description="Enter code" submitLabel="Confirm" onSubmit={onSubmit} />,
  )
  return onOpenChange
}

describe("MfaCodeDialog", () => {
  it("ignores Escape while the code is in flight and shows the refusal afterwards", async () => {
    // ARRANGE
    let reject!: (error: unknown) => void
    const onSubmit = vi.fn(() => new Promise<void>((_, rej) => { reject = rej }))
    const onOpenChange = renderDialog(onSubmit)
    const user = userEvent.setup()

    // ACT
    await user.keyboard("123456")
    await user.click(screen.getByRole("button", { name: "Confirm" }))
    await user.keyboard("{Escape}")
    reject(new ApiError(401, { type: "https://beechcms.dev/problems/mfa-invalid-code" }))

    // ASSERT
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: /cancel/i })).toBeDisabled()
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument())
  })
})
