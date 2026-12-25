// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import * as React from "react"
import type { EntryTemplate, EntryTemplatePrefill, EntryTemplateSummary } from "@beechcms/core"

const mocked = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  detail: vi.fn(),
  patch: vi.fn(),
  remove: vi.fn(),
  prefill: vi.fn(),
}))

vi.mock("@/lib/rpc", () => ({
  rpc: {
    api: {
      content: {
        ":slug": {
          "entry-templates": {
            $get: mocked.list,
            $post: mocked.create,
            ":templateId": {
              $get: mocked.detail,
              $patch: mocked.patch,
              $delete: mocked.remove,
              prefill: { $get: mocked.prefill },
            },
          },
        },
      },
    },
  },
}))
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) => (options?.count === undefined ? key : `${key}:${options.count}`),
  }),
}))

import { toast } from "sonner"
import { ApiError } from "@/lib/http/api-error"
import {
  ENTRY_TEMPLATES_QUERY_KEY,
  useApplyEntryTemplate,
  useDeleteEntryTemplate,
  useEntryTemplate,
  useEntryTemplates,
  useSaveEntryTemplate,
} from "../../hooks/use-entry-templates"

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

function templateAnswer(id: string, name: string, values: Record<string, unknown>): { json: () => Promise<EntryTemplate> } {
  const template: EntryTemplate = { id, seedSlug: "posts", name, createdAt: 1, updatedAt: 1, updatedBy: "u", values, concealed: [] }
  return { json: async () => template }
}

function problem(status: number, code: string): ApiError {
  return new ApiError(status, { type: `https://beechcms.dev/problems/${code}` })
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
      prefillAnswer({ values: {}, issues: [{ field: "count", expected: "number", received: "string", message: "Expected number" }], allValuesDiscarded: true })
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
          { field: "count", expected: "number", received: "string", message: "Expected number" },
          { field: "summary.en", expected: "string", received: "number", message: "Expected text" },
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

describe("useEntryTemplate", () => {
  let queryClient: QueryClient

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = makeQueryClient()
  })

  it("sends no request without a template id", async () => {
    renderHook(() => useEntryTemplate("posts", undefined, { enabled: true }), { wrapper: wrapper(queryClient) })

    await Promise.resolve()

    expect(mocked.detail).not.toHaveBeenCalled()
  })

  it("returns the template's name and values", async () => {
    mocked.detail.mockResolvedValueOnce(templateAnswer(WEEKLY_ID, "Weekly digest", { title: "Digest" }))

    const { result } = renderHook(() => useEntryTemplate("posts", WEEKLY_ID, { enabled: true }), {
      wrapper: wrapper(queryClient),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toMatchObject({ name: "Weekly digest", values: { title: "Digest" } })
    expect(mocked.detail).toHaveBeenCalledWith({ param: { slug: "posts", templateId: WEEKLY_ID } })
  })
})

describe("useSaveEntryTemplate", () => {
  let queryClient: QueryClient
  const input = { name: "Weekly digest", values: { title: "Digest" } }

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = makeQueryClient()
  })

  it("creates with POST when there is no template id, shows created and refetches the list", async () => {
    mocked.list.mockResolvedValue({ json: async () => [] })
    mocked.create.mockResolvedValueOnce(templateAnswer(WEEKLY_ID, input.name, input.values))
    const { result } = renderHook(
      () => ({ list: useEntryTemplates("posts", { enabled: true }), saver: useSaveEntryTemplate("posts") }),
      { wrapper: wrapper(queryClient) }
    )
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true))
    mocked.list.mockClear()

    const outcome = await result.current.saver.save({ templateId: undefined, ...input })

    expect(outcome).toEqual({ ok: true })
    expect(mocked.create).toHaveBeenCalledWith({ param: { slug: "posts" }, json: input })
    expect(mocked.patch).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith("entryTemplates.editor.created")
    await waitFor(() => expect(mocked.list).toHaveBeenCalledTimes(1))
  })

  it("updates with PATCH when a template id is given and shows saved", async () => {
    mocked.patch.mockResolvedValueOnce(templateAnswer(WEEKLY_ID, input.name, input.values))
    const { result } = renderHook(() => useSaveEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    const outcome = await result.current.save({ templateId: WEEKLY_ID, ...input })

    expect(outcome).toEqual({ ok: true })
    expect(mocked.patch).toHaveBeenCalledWith({ param: { slug: "posts", templateId: WEEKLY_ID }, json: input })
    expect(mocked.create).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith("entryTemplates.editor.saved")
  })

  it("answers a 400 validation failure with its field errors and no toast", async () => {
    const errors = [{ field: "publish_on", message: "Unknown date expression" }]
    mocked.create.mockRejectedValueOnce(new ApiError(400, { type: "https://beechcms.dev/problems/content-validation-failed", errors }))
    const { result } = renderHook(() => useSaveEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    const outcome = await result.current.save({ templateId: undefined, ...input })

    expect(outcome).toEqual({ ok: false, fieldErrors: errors })
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("answers a 409 name conflict with a name error", async () => {
    mocked.create.mockRejectedValueOnce(problem(409, "content-entry-template-name-taken"))
    const { result } = renderHook(() => useSaveEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    const outcome = await result.current.save({ templateId: undefined, ...input })

    expect(outcome).toEqual({ ok: false, nameError: "entryTemplates.editor.nameTaken" })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("shows the limit notice and answers not ok on a 409 limit", async () => {
    mocked.create.mockRejectedValueOnce(problem(409, "content-entry-template-limit-reached"))
    const { result } = renderHook(() => useSaveEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    const outcome = await result.current.save({ templateId: undefined, ...input })

    expect(outcome).toEqual({ ok: false })
    expect(toast.error).toHaveBeenCalledWith("entryTemplates.editor.limitReached")
  })

  it("shows the generic failure for any other error", async () => {
    mocked.create.mockRejectedValueOnce(new ApiError(500, null))
    const { result } = renderHook(() => useSaveEntryTemplate("posts"), { wrapper: wrapper(queryClient) })

    const outcome = await result.current.save({ templateId: undefined, ...input })

    expect(outcome).toEqual({ ok: false })
    expect(toast.error).toHaveBeenCalledWith("entryTemplates.editor.saveFailed")
  })
})

describe("useDeleteEntryTemplate", () => {
  let queryClient: QueryClient

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = makeQueryClient()
  })

  it("deletes, shows deleted and refetches the list", async () => {
    mocked.list.mockResolvedValue({ json: async () => [summary(WEEKLY_ID, "Weekly digest")] })
    mocked.remove.mockResolvedValueOnce({})
    const { result } = renderHook(
      () => ({ list: useEntryTemplates("posts", { enabled: true }), remove: useDeleteEntryTemplate("posts") }),
      { wrapper: wrapper(queryClient) }
    )
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true))
    mocked.list.mockClear()

    result.current.remove.mutate(WEEKLY_ID)

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("entryTemplates.delete.done"))
    expect(mocked.remove).toHaveBeenCalledWith({ param: { slug: "posts", templateId: WEEKLY_ID } })
    await waitFor(() => expect(mocked.list).toHaveBeenCalledTimes(1))
  })

  it("refetches the list without an error toast when the template was already gone", async () => {
    mocked.list.mockResolvedValue({ json: async () => [] })
    mocked.remove.mockRejectedValueOnce(problem(404, "content-entry-template-not-found"))
    const { result } = renderHook(
      () => ({ list: useEntryTemplates("posts", { enabled: true }), remove: useDeleteEntryTemplate("posts") }),
      { wrapper: wrapper(queryClient) }
    )
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true))
    mocked.list.mockClear()

    result.current.remove.mutate(WEEKLY_ID)

    await waitFor(() => expect(mocked.list).toHaveBeenCalledTimes(1))
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })
})
