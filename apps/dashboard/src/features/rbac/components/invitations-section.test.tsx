// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { InvitationsSection } from "./invitations-section"

const mockInvitations = vi.fn()
const mockRegenerate = vi.fn()
vi.mock("../hooks/use-rbac", () => ({
  useInvitations: () => mockInvitations(),
  useRbacRoles: () => ({ data: [{ id: "r1", name: "Editor" }] }),
  useRegenerateInvitation: () => ({ mutateAsync: mockRegenerate }),
  useRevokeInvitation: () => ({ mutate: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("./invite-dialog", () => ({ InviteDialog: () => null }))
vi.mock("@/features/shared", () => ({
  useSchema: () => ({ data: [{ slug: "articles", label: "Article", labelPlural: "Articles" }] }),
}))

describe("InvitationsSection", () => {
  it("an accepted invitation exposes no Regenerate action", () => {
    mockInvitations.mockReturnValue({
      data: [
        { id: "i1", email: "pending@beech.local", roleId: "r1", roleName: "Editor", scope: "articles", invitedBy: "u1", expiresAt: Math.floor(Date.now() / 1000) + 86400, createdAt: 0, status: "pending" },
        { id: "i2", email: "accepted@beech.local", roleId: "r1", roleName: "Editor", scope: "articles", invitedBy: "u1", expiresAt: Math.floor(Date.now() / 1000) + 86400, createdAt: 0, status: "accepted" },
      ],
      isLoading: false,
    })
    render(<InvitationsSection />)

    expect(screen.getByText("pending@beech.local")).toBeInTheDocument()
    expect(screen.getByText("accepted@beech.local")).toBeInTheDocument()
    // Two rows, but only the pending one gets a regenerate button (2 buttons: regenerate+revoke vs just revoke).
    const allButtons = screen.getAllByRole("button")
    // header Invite button + revoke per row (2) + regenerate for pending row only (1) = 4
    expect(allButtons.length).toBe(4)
  })

  it.each([
    [true, "Invitation emailed"],
    [false, "Invitation ready. Email is not set up: copy the invite link and send it yourself."],
  ])("after a regenerate with emailQueued %s, tells the truth about the email", async (emailQueued, message) => {
    vi.mocked(toast.success).mockClear()
    mockInvitations.mockReturnValue({
      data: [{ id: "i1", email: "pending@beech.local", roleId: "r1", roleName: "Editor", scope: "articles", invitedBy: "u1", expiresAt: 4102444800, createdAt: 0, status: "pending" }],
      isLoading: false,
    })
    mockRegenerate.mockResolvedValue({ id: "i1", expiresAt: 4102444800, emailQueued, inviteUrl: "https://cms.test/admin/accept-invite?token=t" })
    render(<InvitationsSection />)

    await userEvent.click(screen.getByRole("button", { name: "Regenerate the invitation for pending@beech.local" }))

    expect(toast.success).toHaveBeenCalledWith(message)
    expect(screen.getByRole("button", { name: "Copy the invite link for pending@beech.local" })).toBeInTheDocument()
  })
})
