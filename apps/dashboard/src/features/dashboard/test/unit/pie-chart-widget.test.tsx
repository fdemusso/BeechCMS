// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import React from "react"

import { widgetClientFromGet, type WidgetGet } from "@/test/widget-client"
import { WidgetSdkProvider } from "@beechcms/widget-sdk"
import { PieChartWidget } from "@/features/dashboard/components/widgets/pie-chart-widget"

const widgetGet = vi.fn<WidgetGet>()
const widgetClient = widgetClientFromGet((url, config) => widgetGet(url, config))

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
}

function renderWithClient(ui: React.ReactElement) {
  const client = makeQueryClient()
  return render(
    <QueryClientProvider client={client}>
      <WidgetSdkProvider client={widgetClient}>
        {ui}
      </WidgetSdkProvider>
    </QueryClientProvider>,
  )
}

describe("PieChartWidget", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows the empty state when there are no slices", async () => {
    ;widgetGet.mockResolvedValue({ data: { slices: [], total: 0 } })

    renderWithClient(<PieChartWidget config={{ seedSlug: "posts", column: "status" }} title="Pie Chart" />)

    await waitFor(() => expect(screen.getByText("No data yet")).toBeInTheDocument())
  })

  it("names each slice with its share, and the total in the middle", async () => {
    ;widgetGet.mockResolvedValue({
      data: { slices: [{ label: "published", value: 5 }, { label: "draft", value: 2 }], total: 7 },
    })

    renderWithClient(<PieChartWidget config={{ seedSlug: "posts", column: "status", limit: 8 }} title="Pie Chart" />)

    expect(await screen.findByRole("button", { name: "published 71%" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "draft 29%" })).toBeInTheDocument()
    expect(screen.getByText("7")).toBeInTheDocument()
  })

  it("gathers the values past the limit in an Other slice", async () => {
    widgetGet.mockResolvedValue({ data: { slices: [{ label: "cat-0", value: 6 }], total: 8 } })

    renderWithClient(<PieChartWidget config={{ seedSlug: "posts", column: "category", limit: 1 }} title="Pie Chart" />)

    expect(await screen.findByRole("button", { name: "Other 25%" })).toBeInTheDocument()
  })

  it("asks for the formula and the filters of the settings", async () => {
    widgetGet.mockResolvedValue({ data: { slices: [{ label: "pro", value: 90 }], total: 90 } })
    const formula = { op: "sum" as const, column: "mrr" }
    const filters = [{ column: "status", op: "eq" as const, compare: { kind: "value" as const, value: "published" } }]

    renderWithClient(<PieChartWidget config={{ seedSlug: "posts", column: "plan", formula, filters }} title="Pie Chart" />)

    expect(await screen.findByRole("button", { name: "pro 100%" })).toBeInTheDocument()
    const [, request] = widgetGet.mock.calls[0]
    expect(request?.params).toMatchObject({ formula: JSON.stringify(formula), filters: JSON.stringify(filters) })
  })

  it("leaves a slice out of the total after a click on it in the legend", async () => {
    widgetGet.mockResolvedValue({ data: { slices: [{ label: "cat-0", value: 6 }, { label: "cat-1", value: 2 }], total: 8 } })
    renderWithClient(<PieChartWidget config={{ seedSlug: "posts", column: "category" }} title="Pie Chart" />)

    fireEvent.click(await screen.findByRole("button", { name: "cat-0 75%" }))

    expect(screen.getByRole("button", { name: "cat-0" })).toHaveAttribute("aria-pressed", "false")
    expect(screen.getByRole("button", { name: "cat-1 100%" })).toBeInTheDocument()
    expect(screen.getByText("2")).toBeInTheDocument()
  })
})
