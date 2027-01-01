// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import React from "react"

import { widgetClientFromGet, type WidgetGet } from "@/test/widget-client"
import { WidgetSdkProvider } from "@beechcms/widget-sdk"
import { StatWidget } from "@/features/dashboard/components/widgets/stat-widget"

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

describe("StatWidget", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("renders the aggregate value and label with minimal config", async () => {
    ;widgetGet.mockImplementation((url: string) => {
      if (url === "/widget/aggregate/posts") return Promise.resolve({ data: { value: 42, window: "month" } })
      if (url === "/widget/growth/posts") return Promise.resolve({ data: { current: 42, previous: 40, percentageChange: 5, trend: "up" } })
      throw new Error(`Unexpected widget get("${url}")`)
    })

    renderWithClient(<StatWidget config={{ seedSlug: "posts", label: "Posts" }} />)

    await waitFor(() => expect(screen.getByText("42")).toBeInTheDocument())
    expect(screen.getByText("Posts")).toBeInTheDocument()
  })

  it("shows no change over time when the period is all time", async () => {
    widgetGet.mockImplementation((url: string) => {
      if (url === "/widget/aggregate/posts") return Promise.resolve({ data: { value: 42, window: "all" } })
      return Promise.resolve({ data: { current: 42, previous: 0, percentageChange: 100, trend: "up" } })
    })

    renderWithClient(<StatWidget config={{ seedSlug: "posts", label: "Posts", window: "all", showTrend: true }} />)

    await waitFor(() => expect(screen.getByText("42")).toBeInTheDocument())
    expect(screen.queryByText(/100%/)).not.toBeInTheDocument()
  })

  it("names the earlier period next to the change", async () => {
    widgetGet.mockImplementation((url: string) => {
      if (url === "/widget/aggregate/posts") return Promise.resolve({ data: { value: 42, window: "month" } })
      if (url === "/widget/timeseries/posts") return Promise.resolve({ data: { points: [] } })
      return Promise.resolve({ data: { current: 42, previous: 40, percentageChange: -5, trend: "down" } })
    })

    renderWithClient(<StatWidget config={{ seedSlug: "posts", label: "Posts" }} />)

    expect(await screen.findByText("5%")).toBeInTheDocument()
    expect(screen.getByText("vs prior month")).toBeInTheDocument()
  })

  it("asks for no change and no trend line when the trend is off", async () => {
    widgetGet.mockResolvedValue({ data: { value: 42, window: "month" } })

    renderWithClient(<StatWidget config={{ seedSlug: "posts", label: "Posts", showTrend: false }} />)

    await waitFor(() => expect(screen.getByText("42")).toBeInTheDocument())
    expect(widgetGet.mock.calls.map(([url]) => url)).toEqual(["/widget/aggregate/posts"])
  })

  it("writes the number and its target with the prefix, and how much of the target is reached", async () => {
    widgetGet.mockResolvedValue({ data: { value: 30, window: "month" } })

    renderWithClient(<StatWidget config={{ seedSlug: "posts", label: "Sales", showTrend: false, prefix: "€", target: 120 }} />)

    expect(await screen.findByText("€30")).toBeInTheDocument()
    expect(screen.getByText("€120")).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: "Sales" })).toBeInTheDocument()
  })

  it("asks for the change only when the trend has no drawing", async () => {
    widgetGet.mockImplementation((url: string) => {
      if (url === "/widget/aggregate/posts") return Promise.resolve({ data: { value: 42, window: "month" } })
      return Promise.resolve({ data: { current: 42, previous: 40, percentageChange: 5, trend: "up" } })
    })

    renderWithClient(<StatWidget config={{ seedSlug: "posts", label: "Posts", trendStyle: "none" }} />)

    expect(await screen.findByText("5%")).toBeInTheDocument()
    expect(widgetGet.mock.calls.map(([url]) => url)).not.toContain("/widget/timeseries/posts")
  })

  it("renders an error state with retry when the aggregate request fails", async () => {
    ;widgetGet.mockRejectedValue(new Error("network error"))

    renderWithClient(<StatWidget config={{ seedSlug: "posts", label: "Posts" }} />)

    await waitFor(() => expect(screen.getByRole("button")).toBeInTheDocument())
  })
})
