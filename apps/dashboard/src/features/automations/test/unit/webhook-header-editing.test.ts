// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Automation } from "../../api/automations.api"
import { useAutomationEditor } from "../../components/automation-editor/use-automation-editor"

const update = vi.hoisted(() => vi.fn())
vi.mock("../../hooks/use-update-automation", () => ({ useUpdateAutomation: () => ({ mutateAsync: update, isPending: false }) }))
vi.mock("../../hooks/use-create-automation", () => ({ useCreateAutomation: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { name: "Ada" } }) }))

const automation: Automation = {
  id: "aut-1",
  seed_slug: "posts",
  name: "Notify",
  enabled: true,
  triggers: [{ event: "create" }],
  trigger_conditions: null,
  actions: [{ type: "webhook", url: "https://example.com/hook", method: "POST", headers: { Authorization: null }, body_template: "{}" }],
  concealed_access: true,
  created_at: 0,
  updated_at: 0,
}

describe("editing an automation with a stored webhook header", () => {
  beforeEach(() => update.mockReset())

  const renderEditor = () =>
    renderHook(() => useAutomationEditor({ seedSlug: "posts", seedDisplayName: "Posts", automation, open: true, onSuccess: () => {} }))

  it("sends the untouched header as null, so the stored value is kept", async () => {
    const { result } = renderEditor()

    await act(() => result.current.onSubmit())

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ actions: [expect.objectContaining({ headers: { Authorization: null } })] }) }),
    )
  })

  it("asks for the value again when the URL changes, and sends nothing", async () => {
    const { result } = renderEditor()
    act(() => result.current.form.setValue("actions.0.url", "https://example.org/hook"))

    await act(() => result.current.onSubmit())

    expect(update).not.toHaveBeenCalled()
    expect(result.current.form.getFieldState("actions.0.headers.0.value").error?.message).toBe("automations.editor.errors.headerValueRequired")
  })
})
