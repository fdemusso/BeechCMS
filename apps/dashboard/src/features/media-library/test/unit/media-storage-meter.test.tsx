// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

vi.mock("../../api/media-library.api", () => ({ fetchStorageUsage: vi.fn() }))

import { fetchStorageUsage } from "../../api/media-library.api"
import { MediaStorageMeter } from "../../components/media-storage-meter"

const GB = 1024 * 1024 * 1024
const ALLOWANCE_BYTES = 10 * GB

function renderMeter() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MediaStorageMeter />
    </QueryClientProvider>,
  )
}

describe("MediaStorageMeter", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows the used bytes against the whole-GB allowance and the file count", async () => {
    vi.mocked(fetchStorageUsage).mockResolvedValue({ totalBytes: 5 * GB, limitBytes: ALLOWANCE_BYTES, fileCount: 8 })

    renderMeter()

    expect(await screen.findByText("5.00 GB of 10 GB free allowance")).toBeInTheDocument()
    expect(screen.getByText("8 files")).toBeInTheDocument()
  })

  it("gives the bar its name and a value clamped to 100 above the allowance", async () => {
    vi.mocked(fetchStorageUsage).mockResolvedValue({ totalBytes: 12 * GB, limitBytes: ALLOWANCE_BYTES, fileCount: 8 })

    renderMeter()

    const bar = await screen.findByRole("progressbar", { name: "Share of the free allowance (10 GB)" })
    expect(bar).toHaveAttribute("aria-valuenow", "100")
    expect(screen.getByText("12.00 GB of 10 GB free allowance")).toBeInTheDocument()
  })

  it("renders a skeleton while loading and nothing after a failed read", async () => {
    vi.mocked(fetchStorageUsage).mockRejectedValue(new Error("forbidden"))

    const { container } = renderMeter()

    expect(container.querySelector('[data-slot="skeleton"]')).toBeInTheDocument()
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})
