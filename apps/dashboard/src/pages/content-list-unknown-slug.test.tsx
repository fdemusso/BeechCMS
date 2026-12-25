// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter, Route, Routes } from "react-router-dom"

vi.mock("@/features/navigation", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <>{children}</>,
  PageBody: () => null,
  PageHeader: () => null,
  PageShellLoading: () => null,
}))
vi.mock("@/features/schema", () => ({ useActiveSeed: () => ({ seed: null, isLoading: false }) }))
vi.mock("@/features/shared/hooks/use-permissions", () => ({ usePermissions: () => ({ can: () => false }) }))

import { ContentListPage } from "@/pages/content-list"

describe("ContentListPage with a slug that names no content type", () => {
  it("shows the not-found message for the removed /content/create-new address", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/content/create-new"]}>
          <Routes>
            <Route path="/content/:slug" element={<ContentListPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.getByText('Seed "create-new" not found')).toBeInTheDocument()
  })
})
