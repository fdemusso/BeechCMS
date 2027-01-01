// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

const mocked = vi.hoisted(() => ({ list: vi.fn(), publish: vi.fn() }))

vi.mock("@/lib/rpc", () => ({
  rpc: {
    api: { content: { ":slug": { $get: mocked.list, ":id": { draft: { publish: { $post: mocked.publish } } } } } },
  },
}))

import {
  usePendingDrafts,
  usePublishPendingDraft,
  useRecentContent,
  WIDGET_ENTRIES_KEYS,
} from "@/features/dashboard/hooks/use-widget-entries"

const OAK = { id: "entry-1", slug: "oak", status: "draft", data: { name: "Oak" }, created_at: 0, updated_at: 0 }

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return { client, wrapper }
}

beforeEach(() => {
  mocked.list.mockReset().mockResolvedValue({ json: async () => ({ items: [OAK] }) })
  mocked.publish.mockReset().mockResolvedValue({})
})

describe("useRecentContent", () => {
  it("asks for the five entries changed last", async () => {
    const { wrapper } = setup()

    const { result } = renderHook(() => useRecentContent("trees"), { wrapper })

    await waitFor(() => expect(result.current.data).toEqual([OAK]))
    expect(mocked.list).toHaveBeenCalledWith({
      param: { slug: "trees" },
      query: { limit: "5", sortBy: "updated_at", sortDir: "desc" },
    })
  })

  it("asks for nothing without a content type", () => {
    const { wrapper } = setup()

    const { result } = renderHook(() => useRecentContent(""), { wrapper })

    expect(result.current.fetchStatus).toBe("idle")
    expect(mocked.list).not.toHaveBeenCalled()
  })
})

describe("usePendingDrafts", () => {
  it("reads an answer that is a plain list", async () => {
    mocked.list.mockResolvedValue({ json: async () => [OAK] })
    const { wrapper } = setup()

    const { result } = renderHook(() => usePendingDrafts("trees"), { wrapper })

    await waitFor(() => expect(result.current.data).toEqual([OAK]))
    expect(mocked.list).toHaveBeenCalledWith({ param: { slug: "trees" }, query: { has_pending_draft: "1", limit: "10" } })
  })
})

describe("usePublishPendingDraft", () => {
  it("publishes the draft and marks both lists of that type as stale", async () => {
    const { client, wrapper } = setup()
    client.setQueryData(WIDGET_ENTRIES_KEYS.pendingDrafts("trees"), [OAK])
    client.setQueryData(WIDGET_ENTRIES_KEYS.recentContent("trees"), [OAK])
    client.setQueryData(WIDGET_ENTRIES_KEYS.recentContent("authors"), [])
    const { result } = renderHook(() => usePublishPendingDraft("trees"), { wrapper })

    await result.current.mutateAsync("entry-1")

    expect(mocked.publish).toHaveBeenCalledWith({ param: { slug: "trees", id: "entry-1" } })
    expect(client.getQueryState(WIDGET_ENTRIES_KEYS.pendingDrafts("trees"))?.isInvalidated).toBe(true)
    expect(client.getQueryState(WIDGET_ENTRIES_KEYS.recentContent("trees"))?.isInvalidated).toBe(true)
    expect(client.getQueryState(WIDGET_ENTRIES_KEYS.recentContent("authors"))?.isInvalidated).toBe(false)
  })
})
