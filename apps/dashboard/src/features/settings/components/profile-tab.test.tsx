// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("sonner", () => ({ toast: toastMock }))

vi.mock("../hooks/use-settings", () => ({
  useProfile: vi.fn(),
  useUpdateProfile: vi.fn(),
  useChangePassword: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useUpdateAvatar: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useRemoveAvatar: vi.fn(),
  useMfaStatus: vi.fn(() => ({ data: "none" })),
}))

import { ApiError } from "@/lib/http/api-error"
import { useMfaStatus, useProfile, useUpdateProfile, useRemoveAvatar, useChangePassword } from "../hooks/use-settings"
import { ProfileTab } from "./profile-tab"

describe("ProfileTab", () => {
  const updateProfile = vi.fn()
  const removeAvatar = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    updateProfile.mockResolvedValue({ success: true })
    removeAvatar.mockResolvedValue(undefined)
    vi.mocked(useMfaStatus).mockReturnValue({ data: "none" } as unknown as ReturnType<typeof useMfaStatus>)
    vi.mocked(useRemoveAvatar).mockReturnValue({ mutateAsync: removeAvatar, isPending: false } as unknown as ReturnType<typeof useRemoveAvatar>)
    vi.mocked(useUpdateProfile).mockReturnValue({ mutateAsync: updateProfile, isPending: false } as unknown as ReturnType<typeof useUpdateProfile>)
    vi.mocked(useProfile).mockReturnValue({
      data: { name: "Ada", surname: "Lovelace", email: "ada@example.com", avatarUrl: null },
      isLoading: false,
    } as unknown as ReturnType<typeof useProfile>)
  })

  it("sends an emptied name and surname as empty strings so the user can clear them", () => {
    render(<ProfileTab />)
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "" } })
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "" } })

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))

    expect(updateProfile).toHaveBeenCalledWith({ name: "", surname: "", email: "ada@example.com" })
  })

  function changeEmail() {
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@example.com" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
  }

  it("asks for the password in a popup when the server wants it, then saves the same profile with it", async () => {
    const needsPassword = new ApiError(403, { type: "reauth-required" })
    updateProfile.mockRejectedValueOnce(needsPassword)
    render(<ProfileTab />)
    changeEmail()
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText("Current password"), { target: { value: "my-password-1" } })

    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }))

    await vi.waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(2))
    expect(updateProfile).toHaveBeenLastCalledWith({
      name: "Ada", surname: "Lovelace", email: "new@example.com", currentPassword: "my-password-1", mfaCode: undefined,
    })
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledTimes(1)
  })

  it("asks for the two-factor code with the password when two-factor is on", async () => {
    vi.mocked(useMfaStatus).mockReturnValue({ data: "active" } as unknown as ReturnType<typeof useMfaStatus>)
    updateProfile.mockRejectedValueOnce(new ApiError(403, { type: "reauth-required" }))
    render(<ProfileTab />)

    changeEmail()

    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByLabelText("Two-factor code")).toBeInTheDocument()
  })

  it("toasts a refusal that the password cannot solve, without opening the popup", async () => {
    updateProfile.mockRejectedValueOnce(new ApiError(403, { type: "session-required" }))
    render(<ProfileTab />)

    changeEmail()

    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Sign in again to continue."))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  function withAvatar(hasCustomAvatar: boolean) {
    vi.mocked(useProfile).mockReturnValue({
      data: { name: "Ada", surname: "Lovelace", email: "ada@example.com", avatarUrl: "https://cdn.example.com/ada.png", hasCustomAvatar },
      isLoading: false,
    } as unknown as ReturnType<typeof useProfile>)
  }

  it("offers to remove the photo only when it is the user's own", () => {
    withAvatar(false)
    const { unmount } = render(<ProfileTab />)
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument()
    unmount()

    withAvatar(true)
    render(<ProfileTab />)
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeInTheDocument()
  })

  it("removing the photo clears it on the server", () => {
    withAvatar(true)
    render(<ProfileTab />)

    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }))

    expect(removeAvatar).toHaveBeenCalled()
  })

  it("the photo circle itself is the change-photo button", () => {
    withAvatar(false)
    render(<ProfileTab />)
    expect(screen.getByRole("button", { name: "Change photo" })).toBeInTheDocument()
  })

  it("every password field has an eye, and the new password shows its strength once typed", () => {
    render(<ProfileTab />)
    expect(screen.getAllByRole("button", { name: "Show password" })).toHaveLength(3)
    expect(screen.queryByTestId("password-strength-indicator")).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "Tr0ub4dor&3-horse" } })

    expect(screen.getByTestId("password-strength-indicator")).toBeInTheDocument()
  })
  function withPasswordMutation(mutateAsync: ReturnType<typeof vi.fn>) {
    vi.mocked(useChangePassword).mockReturnValue({ mutateAsync, isPending: false } as unknown as ReturnType<typeof useChangePassword>)
  }

  function fillPasswords() {
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old-password-1" } })
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password-22" } })
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "new-password-22" } })
  }

  it("asks for the code in a popup only after the password was accepted, then sends it with the new password", async () => {
    const needsCode = new ApiError(403, { type: "https://beechcms.dev/problems/mfa-code-required" })
    const changePassword = vi.fn().mockRejectedValueOnce(needsCode).mockResolvedValueOnce(undefined)
    withPasswordMutation(changePassword)
    render(<ProfileTab />)
    fillPasswords()
    expect(screen.queryByLabelText("Two-factor code")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Update password" }))

    await userEvent.setup().type(await screen.findByLabelText("Two-factor code"), "123456")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Update password" }))

    await vi.waitFor(() => expect(changePassword).toHaveBeenCalledTimes(2))
    expect(changePassword).toHaveBeenNthCalledWith(1, { currentPassword: "old-password-1", newPassword: "new-password-22" })
    expect(changePassword).toHaveBeenNthCalledWith(2, { currentPassword: "old-password-1", newPassword: "new-password-22", mfaCode: "123456" })
  })

  it("refuses a new password equal to the current one before any request", () => {
    const changePassword = vi.fn()
    withPasswordMutation(changePassword)
    render(<ProfileTab />)
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "same-password-1" } })
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "same-password-1" } })
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "same-password-1" } })

    fireEvent.click(screen.getByRole("button", { name: "Update password" }))

    expect(changePassword).not.toHaveBeenCalled()
    expect(document.getElementById("password-form-error")).not.toBeNull()
  })

  it("shows no code field and sends no mfaCode when two-factor is off", async () => {
    const changePassword = vi.fn().mockResolvedValue(undefined)
    withPasswordMutation(changePassword)
    render(<ProfileTab />)
    fillPasswords()

    fireEvent.click(screen.getByRole("button", { name: "Update password" }))

    await vi.waitFor(() => expect(changePassword).toHaveBeenCalledTimes(1))
    expect(screen.queryByLabelText("Two-factor code")).not.toBeInTheDocument()
    expect(changePassword).toHaveBeenCalledWith({ currentPassword: "old-password-1", newPassword: "new-password-22" })
  })

  it("shows a refused password inside the form instead of in a toast", async () => {
    const refused = new ApiError(403, { type: "https://beechcms.dev/problems/invalid-credentials" })
    const changePassword = vi.fn().mockRejectedValue(refused)
    withPasswordMutation(changePassword)
    render(<ProfileTab />)
    fillPasswords()

    fireEvent.click(screen.getByRole("button", { name: "Update password" }))

    await vi.waitFor(() => expect(document.getElementById("password-form-error")).not.toBeNull())
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it("toasts the rule the API refused the new password for, not the generic failure", async () => {
    const refused = new ApiError(400, { error: "Password must be at least 8 characters long" })
    const changePassword = vi.fn().mockRejectedValue(refused)
    withPasswordMutation(changePassword)
    render(<ProfileTab />)
    fillPasswords()

    fireEvent.click(screen.getByRole("button", { name: "Update password" }))

    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Password must be at least 8 characters long"))
  })
})
