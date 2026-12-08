// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import * as React from "react"
import type { EntryTemplatePrefill, EntryTemplateSummary } from "@beechcms/core"

const mocked = vi.hoisted(() => ({
  list: vi.fn(),
  prefill: vi.fn(),
}))

vi.mock("@/lib/rpc", () => ({
  rpc: {
    api: {
      content: {
        ":slug": { "entry-templates": { $get: mocked.list, ":templateId": { prefill: { $get: mocked.prefill } } } },
      },
    },
  },
}))
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn() } }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) => (options?.count === undefined ? key : `${key}:${options.count}`),
  }),
}))

import { toast } from "sonner"
import { ApiError } from "@/lib/http/api-error"
import { ENTRY_TEMPLATES_QUERY_KEY, useApplyEntryTemplate, useEntryTemplates } from "../../hooks/use-entry-templates"

const WEEKLY_ID = "5c1e8a40-7d2b-4f63-9a0e-3b4d5c6e7f81"
const LAUNCH_ID = "a9d3f7b2-1c48-4e65-8b0a-6f2e9d1c3a74"

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
}

function wrapper(client: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children)
}

function summary(id: string, name: string): EntryTemplateSummary {
  return { id, seedSlug: "posts", name, createdAt: 1, updatedAt: 1, updatedBy: "u" }
}

function prefillAnswer(overrides: Partial<EntryTemplatePrefill> = {}): { json: () => Promise<EntryTemplatePrefill> } {
  const prefill: EntryTemplatePrefill = { values: { title: "Weekly digest" }, issues: [], allValuesDiscarded: false, ...overrides }
  return { json: async () => prefill }
}

describe("useEntryTemplates", () => {
  let queryClient: QueryClient

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = makeQueryClient()
  })

  it("sends no request while disabled", async () => {
    renderHook(() => useEntryTemplates("posts", { enabled: false }), { wrapper: wrapper(queryClient) })

    await Promise.resolve()

    expect(mocked.list).not.toHaveBeenCalled()
  })

  it("returns the seed's templates in the order the API sends them", async () => {
    const templates = [summary(LAUNCH_ID, "Product launch"), summary(WEEKLY_ID, "Weekly digest")]
    mocked.list.mockResolvedValueOnce({ json: async () => templates })

    const { result } = renderHook(() => useEntryTemplates("posts", { enabled: true }), { wrapper: wrapper(queryClient) })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.map((template) => template.id)).toEqual([LAUNCH_ID, WEEKLY_ID])
    expect(mocked.list).toHaveBeenCalledWith({ param: { slug: "posts" } })
  })
})

describe("useApplyEntryTemplate", () => {
  let queryClient: QueryClient

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = makeQueryClient()
  })

  it("resolves with the prefill and shows no notice when every value was kept", async () => {
    mocked.prefill.mockResolvedValueOnce(prefillAnswer())
    const { result } = renderHook(() => useApplyEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    result.current.mutate(WEEKLY_ID)

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.values).toEqual({ title: "Weekly digest" })
    expect(mocked.prefill).toHaveBeenCalledWith({ param: { slug: "posts", templateId: WEEKLY_ID } })
    expect(toast.info).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("shows the all-discarded notice, and not the left-out count, when allValuesDiscarded is true", async () => {
    mocked.prefill.mockResolvedValueOnce(
      prefillAnswer({ values: {}, issues: [{ field: "count", message: "Expected number" }], allValuesDiscarded: true })
    )
    const { result } = renderHook(() => useApplyEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    result.current.mutate(WEEKLY_ID)

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1))
    expect(toast.info).toHaveBeenCalledWith("entryTemplates.apply.allValuesDiscarded")
  })

  it("shows the left-out count when issues holds two details", async () => {
    mocked.prefill.mockResolvedValueOnce(
      prefillAnswer({
        issues: [
          { field: "count", message: "Expected number" },
          { field: "summary.en", message: "Expected text" },
        ],
      })
    )
    const { result } = renderHook(() => useApplyEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    result.current.mutate(WEEKLY_ID)

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1))
    expect(toast.info).toHaveBeenCalledWith("entryTemplates.apply.valuesLeftOut:2")
  })

  it("shows the not-found error and refetches the template list when the template was deleted", async () => {
    mocked.list.mockResolvedValue({ json: async () => [summary(LAUNCH_ID, "Product launch")] })
    mocked.prefill.mockRejectedValueOnce(
      new ApiError(404, { type: "https://beechcms.dev/problems/content-entry-template-not-found" })
    )
    const { result } = renderHook(
      () => ({ list: useEntryTemplates("posts", { enabled: true }), apply: useApplyEntryTemplate("posts") }),
      { wrapper: wrapper(queryClient) }
    )
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true))
    mocked.list.mockClear()

    result.current.apply.mutate(WEEKLY_ID)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("entryTemplates.apply.notFound"))
    await waitFor(() => expect(mocked.list).toHaveBeenCalledTimes(1))
  })

  it("shows the generic failure for any other error and leaves the list untouched", async () => {
    queryClient.setQueryData(ENTRY_TEMPLATES_QUERY_KEY("posts"), [summary(WEEKLY_ID, "Weekly digest")])
    mocked.prefill.mockRejectedValueOnce(new ApiError(500, null))
    const { result } = renderHook(() => useApplyEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    result.current.mutate(WEEKLY_ID)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("entryTemplates.apply.failed"))
    expect(queryClient.isFetching({ queryKey: ENTRY_TEMPLATES_QUERY_KEY("posts") })).toBe(0)
    expect(queryClient.getQueryState(ENTRY_TEMPLATES_QUERY_KEY("posts"))?.isInvalidated).toBe(false)
  })
})
