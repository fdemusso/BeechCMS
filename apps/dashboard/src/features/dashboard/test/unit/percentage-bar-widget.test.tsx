// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import React from "react"

import { widgetClientFromGet, type WidgetGet } from "@/test/widget-client"
import { WidgetSdkProvider } from "@beechcms/widget-sdk"
import { PercentageBarWidget } from "@/features/dashboard/components/widgets/percentage-bar-widget"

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

const shareWidths = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>("[data-slot=share]")].map((share) => share.style.flexGrow)

describe("PercentageBarWidget", () => {
  beforeEach(() => {
    widgetGet.mockReset()
    widgetGet.mockResolvedValue({ data: { slices: [{ label: "cat-0", value: 6 }, { label: "cat-1", value: 2 }], total: 8 } })
  })

  it("draws one bar as wide as the shares, with the total above it", async () => {
    const { container } = renderWithClient(<PercentageBarWidget config={{ seedSlug: "posts", column: "category" }} title="Mix" />)

    expect(await screen.findByText("8")).toBeInTheDocument()
    expect(shareWidths(container)).toEqual(["6", "2"])
  })

  it("names the part under the pointer in place of the total", async () => {
    const { container } = renderWithClient(<PercentageBarWidget config={{ seedSlug: "posts", column: "category" }} title="Mix" />)
    await screen.findByText("8")

    fireEvent.mouseEnter(container.querySelectorAll("[data-slot=share]")[1])

    expect(screen.getByText("2")).toBeInTheDocument()
    expect(screen.queryByText("8")).not.toBeInTheDocument()
  })
})
