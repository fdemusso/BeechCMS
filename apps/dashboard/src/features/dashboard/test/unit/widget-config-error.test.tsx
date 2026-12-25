// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter } from "react-router-dom"
import type { DashboardWidgetInstance, Seed } from "@beechcms/core"

const mocked = vi.hoisted(() => ({ schema: vi.fn() }))

vi.mock("@/lib/rpc", () => ({ rpc: { api: { schema: { $get: mocked.schema } } } }))

import "@/features/dashboard/registry/builtin-widgets"
import { DashboardLayoutRenderer } from "@/features/dashboard/renderer/dashboard-layout-renderer"

const POSTS = {
  slug: "posts",
  label: "Posts",
  branches: [{ id: "br_01", alias: "title", type: "text", label: "Title" }],
} as unknown as Seed

const NEIGHBOUR: DashboardWidgetInstance = { id: "w-note", type: "core/text", config: { content: "Still here" } }

function renderWidgets(...widgets: DashboardWidgetInstance[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DashboardLayoutRenderer
          layout={{
            version: 1,
            pages: [
              { id: "p1", slug: "overview", label: "Overview", sections: [{ id: "s1", columns: [{ id: "c1", widgets }] }] },
            ],
          }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("WidgetConfigError", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.schema.mockResolvedValue({ json: async () => [POSTS] })
  })

  it("shows the reason in place of an invalid widget while its neighbour renders", () => {
    renderWidgets({ id: "w1", type: "core/text", config: { content: "x", align: "diagonal" } }, NEIGHBOUR)

    expect(screen.getByRole("alert")).toHaveTextContent('Alignment: "diagonal" is not accepted.')
    expect(screen.getByText("Still here")).toBeInTheDocument()
  })

  it("says an unconfigured widget needs setup", () => {
    renderWidgets({ id: "w1", type: "core/recent-content", config: { seedSlug: "" } })

    expect(screen.getByRole("alert")).toHaveTextContent("Needs setup")
  })

  it("shows the error for a field that no longer exists", async () => {
    renderWidgets({ id: "w1", type: "core/pie-chart", config: { seedSlug: "posts", column: "gone" } })

    const alert = await screen.findByRole("alert")

    expect(alert).toHaveTextContent('Column: "gone" is not a field of this content type.')
  })
})
