// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import React from "react"

const mocked = vi.hoisted(() => ({ patch: vi.fn() }))

vi.mock("@/lib/rpc", () => ({
  rpc: { api: { content: { ":slug": { bulk: { $patch: mocked.patch } } } } },
}))

import { useBulkUpdate } from "@/features/content-management/hooks/use-bulk-update"
import { CONTENT_QUERY_KEYS } from "@/features/content-management/consts/content.keys"

const ENTRY_ID = "3f1c2a4e-9b7d-4c1e-8a2f-5d6e7f8a9b0c"

describe("useBulkUpdate", () => {
  let queryClient: QueryClient

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = new QueryClient()
    queryClient.setQueryData(CONTENT_QUERY_KEYS.detail("posts", ENTRY_ID), { id: ENTRY_ID })
  })

  const renderBulkUpdate = () =>
    renderHook(() => useBulkUpdate("posts"), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client: queryClient }, children),
    })

  const isEntryStale = () => queryClient.getQueryState(CONTENT_QUERY_KEYS.detail("posts", ENTRY_ID))?.isInvalidated

  it("marks the cached entries stale after a success", async () => {
    mocked.patch.mockResolvedValueOnce({ json: async () => ({ updated: 1, failed: [] }) })
    const { result } = renderBulkUpdate()

    await act(() => result.current.mutateAsync({ ids: [ENTRY_ID], fields: { title: "New" } }))

    expect(isEntryStale()).toBe(true)
  })

  it("marks the cached entries stale after a timeout too, since some may have been written", async () => {
    mocked.patch.mockRejectedValueOnce(new DOMException("signal timed out", "TimeoutError"))
    const { result } = renderBulkUpdate()

    await act(() => expect(result.current.mutateAsync({ ids: [ENTRY_ID], fields: { title: "New" } })).rejects.toThrow("timed out"))

    expect(isEntryStale()).toBe(true)
  })
})
