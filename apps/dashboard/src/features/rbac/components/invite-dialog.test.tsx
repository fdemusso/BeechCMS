// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { InviteDialog } from "./invite-dialog"

const mockCreate = vi.fn()
vi.mock("../hooks/use-rbac", () => ({
  useRbacRoles: () => ({ data: [{ id: "r1", name: "Editor", permissions: [] }] }),
  useCreateInvitation: () => ({ mutateAsync: mockCreate, isPending: false }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/features/shared", () => ({ usePermissions: () => ({ can: () => true }) }))
vi.mock("./scope-select", () => ({
  ScopeSelect: ({ onValueChange }: { onValueChange: (scope: string) => void }) => (
    <button type="button" onClick={() => onValueChange("articles")}>Articles</button>
  ),
}))

describe("InviteDialog", () => {
  it.each([
    [true, "Invitation emailed"],
    [false, "Invitation ready. Email is not set up: copy the invite link and send it yourself."],
  ])("after an invitation with emailQueued %s, tells the truth about the email", async (emailQueued, message) => {
    vi.mocked(toast.success).mockClear()
    const user = userEvent.setup()
    const inviteUrl = "https://cms.test/admin/accept-invite?token=t"
    const onInvited = vi.fn()
    mockCreate.mockResolvedValue({ id: "i1", emailQueued, inviteUrl })
    render(<InviteDialog open onOpenChange={vi.fn()} onInvited={onInvited} />)
    await user.type(screen.getByLabelText("Email"), "new@beech.local")
    await user.click(screen.getByRole("combobox"))
    await user.click(await screen.findByRole("option", { name: "Editor" }))
    await user.click(screen.getByRole("button", { name: "Articles" }))

    await user.click(screen.getByRole("button", { name: "Invite" }))

    expect(toast.success).toHaveBeenCalledWith(message)
    expect(onInvited).toHaveBeenCalledWith("i1", inviteUrl)
  })
})
