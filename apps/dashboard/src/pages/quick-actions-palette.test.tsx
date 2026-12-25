// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect } from "vitest"
import { render, renderHook, screen, fireEvent } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { useCommandPalette } from "@/features/command-palette"
import { QuickActionsAdapter } from "@/features/dashboard/registry/builtin/quick-actions-adapter"

describe("Quick actions and the command palette", () => {
  it("the new-entry action opens the palette on its create page", () => {
    const { result } = renderHook(() => useCommandPalette())
    render(
      <MemoryRouter>
        <QuickActionsAdapter />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByText("Nuovo Contenuto"))

    expect(result.current.open).toBe(true)
    expect(result.current.pages).toEqual(["root", "create"])
  })
})
