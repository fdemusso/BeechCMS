// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocked = vi.hoisted(() => ({ schema: vi.fn(), entryGet: vi.fn(), draftGet: vi.fn(), draftPut: vi.fn(), publish: vi.fn(), discard: vi.fn(), canGlobally: vi.fn(), settings: vi.fn(), create: vi.fn(), update: vi.fn() }))
vi.mock("@/lib/rpc", () => ({
  rpc: {
    api: {
      schema: { $get: mocked.schema },
      settings: { $get: mocked.settings },
      content: {
        ":slug": {
          $post: mocked.create,
          ":id": {
            $get: mocked.entryGet,
            $put: mocked.update,
            draft: { $get: mocked.draftGet, $put: mocked.draftPut, $delete: mocked.discard, publish: { $post: mocked.publish } },
          },
        },
      },
    },
  },
}))
vi.mock("@/features/shared/hooks/use-permissions", () => ({
  usePermissions: () => ({ can: () => true, canAnywhere: () => true, canGlobally: mocked.canGlobally, effective: {} }),
}))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
// One `t` for every render, as i18next gives: a fresh one would defeat the declaration memo.
vi.mock("react-i18next", () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t }) }
})

import { act, renderHook, waitFor } from "@testing-library/react"
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import type { PropsWithChildren, SyntheticEvent } from "react"
import { MASK_PLACEHOLDER } from "@beechcms/core"
import { CANONICAL_SEEDS, CANONICAL_ENTRIES } from "@beechcms/testing"
import { ApiError } from "@/lib/http/api-error"
import { toast } from "sonner"
import { getPageActionDeclarations, type PageAction } from "@/features/shared/hooks/use-page-actions"
import { useEntryEditorDialog, type UseEntryEditorDialogProps } from "../../hooks/use-entry-editor-dialog"

const entryId = "550e8400-e29b-41d4-a716-446655440000"
const detail = "Discard the draft and re-open the entry."

function draftWriteMock(operation: string) {
  return operation === "save" ? mocked.draftPut : mocked.publish
}

// Draft catches discarded structured errors.
describe("useEntryEditorDialog", () => {
  let client: QueryClient
  let onClose: ReturnType<typeof vi.fn<() => void>>

  beforeEach(() => {
    vi.clearAllMocks()
    mocked.canGlobally.mockReturnValue(true)
    client =new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    onClose = vi.fn<() => void>()
    mocked.schema.mockResolvedValue({ json: async () => CANONICAL_SEEDS })
    mocked.draftGet.mockResolvedValue({ json: async () => ({ data: { title: "Draft" }, updated_at: 5 }) })
    mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data: CANONICAL_ENTRIES[0].data, status: "published", updated_at: 1 }) })
  })

  function conflictAction(): () => void {
    const options = vi.mocked(toast.error).mock.calls.at(-1)?.[1]
    const action = options?.action
    if (!action || typeof action !== "object" || !("onClick" in action)) throw new Error("Missing recovery action")
    return () => action.onClick({} as React.MouseEvent<HTMLButtonElement>)
  }

  async function editor(open?: boolean) {
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>
        <RouterProvider router={createMemoryRouter([{ path: "/", element: children }])} />
      </QueryClientProvider>
    )
    const hook = renderHook(() => useEntryEditorDialog({ schemaSlug: "posts", entryId, isDraftContext: true, onClose, open }), { wrapper })
    await waitFor(() => expect(hook.result.current.formData.title).toBe("Draft"))
    return hook
  }

  async function openEditor() {
    const hook = await editor(true)
    await waitFor(() => expect(getPageActionDeclarations()).toHaveLength(1))
    return hook
  }

  function publishedAction(id: string): PageAction {
    const action = getPageActionDeclarations()[0]?.actions.find((candidate) => candidate.id === id)
    if (!action || action.perform.kind !== "run") throw new Error(`Missing runnable action ${id}`)
    return action
  }

  function runPublishedAction(id: string) {
    const { perform } = publishedAction(id)
    if (perform.kind === "run") perform.run()
  }

  it("offers the layout builder to a manage_seeds@* holder", async () => {
    const { result } = await editor()

    expect(result.current.canEditLayoutFlag).toBe(true)
    expect(mocked.canGlobally).toHaveBeenCalledWith("manage_seeds")
  })

  it("withholds the layout builder without manage_seeds@*", async () => {
    mocked.canGlobally.mockImplementation((permission: string) => permission !== "manage_seeds")

    const { result } = await editor()

    expect(result.current.canEditLayoutFlag).toBe(false)
    expect(mocked.canGlobally).toHaveBeenCalledWith("manage_seeds")
  })

  it.each(["save", "publish"])("draft %s writes nothing while a field is still uploading, then works", async (operation) => {
    const { result } = await editor()
    const run = async () => operation === "save" ? result.current.handleSubmit({ preventDefault() {} } as SyntheticEvent<HTMLFormElement>) : result.current.handlePublishDraft()
    draftWriteMock(operation).mockResolvedValue({ json: async () => ({ updated_at: 6 }) })
    act(() => result.current.reportPendingValue(1))

    await act(run)

    expect(draftWriteMock(operation)).not.toHaveBeenCalled()
    act(() => result.current.reportPendingValue(-1))
    await act(run)
    expect(draftWriteMock(operation)).toHaveBeenCalledTimes(1)
  })

  it.each(["save", "publish"])("highlights fields when draft %s returns validation errors", async (operation) => {
    const rejection = new ApiError(400, { type: "https://beechcms.dev/problems/content-validation-failed", errors: [{ field: "title", message: "Invalid title" }] })
    draftWriteMock(operation).mockRejectedValueOnce(rejection)
    const { result } = await editor()

    await act(async () => operation === "save" ? result.current.handleSubmit({ preventDefault() {} } as SyntheticEvent<HTMLFormElement>) : result.current.handlePublishDraft())

    expect(result.current.fieldErrors.title).toBe("Invalid title")
    expect(toast.error).toHaveBeenCalledWith("content.editor.validation.error")
    expect(onClose).not.toHaveBeenCalled()
  })

  it.each(["save", "publish"])("shows API detail and a recovery action when draft %s conflicts", async (operation) => {
    draftWriteMock(operation).mockRejectedValueOnce(new ApiError(409, { type: `https://beechcms.dev/problems/draft-${operation}-conflict`, detail }))
    const { result } = await editor()

    await act(async () => operation === "save" ? result.current.handleSubmit({ preventDefault() {} } as SyntheticEvent<HTMLFormElement>) : result.current.handlePublishDraft())

    expect(toast.error).toHaveBeenCalledWith(detail, { action: { label: operation === "save" ? "content.editor.reload" : "content.editor.discardDraft.label", onClick: expect.any(Function) } })
    expect(onClose).not.toHaveBeenCalled()
    expect(mocked.discard).not.toHaveBeenCalled()
  })

  it("reloads live and draft values when the save conflict action is selected", async () => {
    mocked.draftPut.mockRejectedValueOnce(new ApiError(409, { type: "https://beechcms.dev/problems/draft-save-conflict", detail }))
    const { result } = await editor()
    await act(async () => result.current.handleSubmit({ preventDefault() {} } as SyntheticEvent<HTMLFormElement>))
    mocked.draftGet.mockResolvedValue({ json: async () => ({ data: { title: "Latest draft" }, updated_at: 6 }) })
    mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data: { title: "Latest live", internal_note: "Latest note" }, status: "published", updated_at: 2 }) })
    const recover = conflictAction()

    await act(async () => { recover() })

    await waitFor(() => expect(result.current.formData.title).toBe("Latest draft"))
    expect(result.current.formData.internal_note).toBe("Latest note")
    expect(mocked.draftGet).toHaveBeenLastCalledWith({ param: { slug: "posts", id: entryId } })
    expect(mocked.entryGet).toHaveBeenCalledWith({ param: { slug: "posts", id: entryId } })
  })

  it("opens discard confirmation when the publish conflict action is selected", async () => {
    mocked.publish.mockRejectedValueOnce(new ApiError(409, { type: "https://beechcms.dev/problems/draft-publish-conflict", detail }))
    const { result } = await editor()
    await act(async () => result.current.handlePublishDraft())
    const recover = conflictAction()

    act(() => recover())

    expect(result.current.showDiscardConfirm).toBe(true)
    expect(mocked.discard).not.toHaveBeenCalled()
  })

  it.each(["save", "publish"])("keeps draft %s open and shows a generic error for unrecognized failures", async (operation) => {
    draftWriteMock(operation).mockRejectedValueOnce({ status: 500 })
    const { result } = await editor()

    await act(async () => operation === "save" ? result.current.handleSubmit({ preventDefault() {} } as SyntheticEvent<HTMLFormElement>) : result.current.handlePublishDraft())

    expect(toast.error).toHaveBeenCalledWith("content.editor.save.error")
    expect(onClose).not.toHaveBeenCalled()
  })

  const submitEvent = { preventDefault() {} } as SyntheticEvent<HTMLFormElement>

  const draftNotFound = new ApiError(404, { type: "https://beechcms.dev/problems/draft-not-found" })
  const sentHeaders = (call: number) => (mocked.draftPut.mock.calls[call][1] as { headers: Record<string, string> }).headers

  it("a draft save is guarded by the version the form was loaded with, not by one read since", async () => {
    mocked.draftPut.mockResolvedValue({ json: async () => ({ success: true, updated_at: 6 }) })
    const { result } = await editor()
    act(() => result.current.handleInputChange("title", "Typed"))
    // Another writer's draft arrives while the form is dirty: the form keeps what it opened with.
    mocked.draftGet.mockResolvedValue({ json: async () => ({ data: { title: "Theirs" }, updated_at: 9 }) })
    await act(async () => { await client.invalidateQueries() })

    await act(async () => result.current.handleSubmit(submitEvent))

    expect(sentHeaders(0)).toEqual({ "If-Match": "5" })
  })

  it("a form opened without a draft saves it only if there is still none", async () => {
    mocked.draftGet.mockRejectedValue(draftNotFound)
    mocked.draftPut.mockResolvedValue({ json: async () => ({ success: true, updated_at: 6 }) })
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>
        <RouterProvider router={createMemoryRouter([{ path: "/", element: children }])} />
      </QueryClientProvider>
    )
    const { result } = renderHook(() => useEntryEditorDialog({ schemaSlug: "posts", entryId, isDraftContext: true, onClose }), { wrapper })
    await waitFor(() => expect(result.current.formData.title).toBe(CANONICAL_ENTRIES[0].data.title))

    await act(async () => result.current.handleSubmit(submitEvent))

    expect(sentHeaders(0)).toEqual({ "If-None-Match": "*" })
  })

  it.each(["draft", "no draft"])("after a failed publish the next save goes on top of the saved version (form opened with %s)", async (opened) => {
    if (opened === "no draft") mocked.draftGet.mockRejectedValue(draftNotFound)
    mocked.draftPut.mockResolvedValue({ json: async () => ({ success: true, updated_at: 6 }) })
    mocked.publish.mockRejectedValue(new ApiError(400, { errors: [{ field: "title", message: "Required" }] }))
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>
        <RouterProvider router={createMemoryRouter([{ path: "/", element: children }])} />
      </QueryClientProvider>
    )
    const { result } = renderHook(() => useEntryEditorDialog({ schemaSlug: "posts", entryId, isDraftContext: true, onClose }), { wrapper })
    await waitFor(() => expect(result.current.formData.title).toBeDefined())
    act(() => result.current.handleInputChange("title", "Typed"))
    // The refetch after the save does not answer in time: only the version the save returned is current.
    mocked.draftGet.mockReturnValue(new Promise(() => {}))
    await act(async () => result.current.handlePublishDraft())

    await act(async () => result.current.handleSubmit(submitEvent))

    expect(sentHeaders(1)).toEqual({ "If-Match": "6" })
    expect(result.current.formData.title).toBe("Typed")
  })

  it("after a draft save conflict the reload action takes the new draft's version", async () => {
    mocked.draftPut.mockRejectedValueOnce(new ApiError(409, { type: "https://beechcms.dev/problems/draft-save-conflict", detail }))
    mocked.draftPut.mockResolvedValue({ json: async () => ({ success: true, updated_at: 10 }) })
    const { result } = await editor()
    await act(async () => result.current.handleSubmit(submitEvent))
    mocked.draftGet.mockResolvedValue({ json: async () => ({ data: { title: "Theirs" }, updated_at: 9 }) })
    const recover = conflictAction()
    await act(async () => { recover() })
    await waitFor(() => expect(result.current.formData.title).toBe("Theirs"))

    await act(async () => result.current.handleSubmit(submitEvent))

    expect(sentHeaders(1)).toEqual({ "If-Match": "9" })
  })

  it("without open the editor publishes nothing", async () => {
    await editor()

    expect(getPageActionDeclarations()).toEqual([])
  })

  it("when open with the draft loaded it publishes the editor's declaration targeting the entry", async () => {
    await openEditor()

    expect(getPageActionDeclarations()[0]).toMatchObject({ hostId: "entry-editor", targetId: entryId })
    expect(getPageActionDeclarations()[0].actions.map((action) => action.id)).toEqual(["save", "publish-draft", "discard-draft", "copy-id"])
  })

  it("does not publish page actions in template mode", async () => {
    // The palette's entry actions (publish, delete) do not apply to a template.
    const templateMode = { name: "Weekly", values: {}, isExisting: false, showsConfidential: true, onSubmit: vi.fn() }
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>
        <RouterProvider router={createMemoryRouter([{ path: "/", element: children }])} />
      </QueryClientProvider>
    )
    const { result } = renderHook(
      () => useEntryEditorDialog({ schemaSlug: "posts", entryId: undefined, isDraftContext: false, onClose, open: true, templateMode }),
      { wrapper }
    )

    await waitFor(() => expect(result.current.seed).toBeDefined())

    expect(getPageActionDeclarations()).toEqual([])
  })

  it("editing a field keeps the published declaration object", async () => {
    // Regression guard: re-publishing per keystroke re-renders the palette on every edit.
    const { result } = await openEditor()
    const before = getPageActionDeclarations()[0]

    act(() => result.current.handleInputChange("title", "Typed"))

    await waitFor(() => expect(result.current.formData.title).toBe("Typed"))
    expect(getPageActionDeclarations()[0]).toBe(before)
  })

  it("running the save action saves the draft through the same request as the submit button", async () => {
    mocked.draftPut.mockResolvedValue({ json: async () => ({ success: true, updated_at: 6 }) })
    await openEditor()

    act(() => runPublishedAction("save"))

    await waitFor(() => expect(mocked.draftPut).toHaveBeenCalledOnce())
    expect(mocked.draftPut).toHaveBeenCalledWith(expect.objectContaining({ param: { slug: "posts", id: entryId } }), expect.anything())
  })

  it("running the publish-draft action publishes through the draft publish request", async () => {
    mocked.publish.mockResolvedValue({ json: async () => ({ success: true }) })
    await openEditor()

    act(() => runPublishedAction("publish-draft"))

    await waitFor(() => expect(mocked.publish).toHaveBeenCalledOnce())
    expect(mocked.publish).toHaveBeenCalledWith({ param: { slug: "posts", id: entryId } })
  })

  it("unmounting the editor withdraws its declaration", async () => {
    const { unmount } = await openEditor()

    unmount()

    expect(getPageActionDeclarations()).toEqual([])
  })

  /** The canonical `posts` seed with policies or options added to some of its branches. */
  function postsSeedWith(overrides: Record<string, object>) {
    return CANONICAL_SEEDS.map((seed) => seed.slug !== "posts" ? seed : {
      ...seed,
      branches: seed.branches.map((branch) => ({ ...branch, ...overrides[branch.alias] })),
    })
  }

  function renderEditor(props: Partial<UseEntryEditorDialogProps> = {}) {
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>
        <RouterProvider router={createMemoryRouter([{ path: "/", element: children }])} />
      </QueryClientProvider>
    )
    return renderHook(
      (overrides: Partial<UseEntryEditorDialogProps>) =>
        useEntryEditorDialog({ schemaSlug: "posts", entryId: undefined, isDraftContext: false, onClose, open: true, ...props, ...overrides }),
      { wrapper, initialProps: {} },
    )
  }

  describe("creating an entry", () => {
    beforeEach(() => mocked.create.mockResolvedValue({ json: async () => ({ id: entryId }) }))

    async function createWithTitle(title: string) {
      const { result } = renderEditor()
      await waitFor(() => expect(result.current.formData).toHaveProperty("title"))
      act(() => result.current.handleInputChange("title", title))
      await act(async () => result.current.handleSubmit(submitEvent))
      return mocked.create.mock.calls[0][0] as { json: Record<string, unknown> }
    }

    it("sends a slug built from a public display name", async () => {
      const sent = await createWithTitle("Mario Rossi")

      expect(sent.json.slug).toBe("mario-rossi")
    })

    it.each([{ classification: "restricted" }, { classification: "confidential" }, { visibility: "masked" }, { public: false }])(
      "sends no slug when the display name is not public and fully visible: %o",
      async (policies) => {
        mocked.schema.mockResolvedValue({ json: async () => postsSeedWith({ title: { policies } }) })

        const sent = await createWithTitle("Mario Rossi")

        expect(sent.json.slug).toBeNull()
      },
    )
  })

  describe("saving an entry with masked fields", () => {
    const masked = { policies: { visibility: "masked" } }

    beforeEach(() => {
      mocked.schema.mockResolvedValue({ json: async () => postsSeedWith({ internal_note: masked, view_count: masked }) })
      // What the detail API answers: a placeholder for a text value, null for any other type.
      const data = { title: "Live", internal_note: MASK_PLACEHOLDER, view_count: null }
      mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data, status: "published", updated_at: 1 }) })
      mocked.update.mockResolvedValue({ json: async () => ({ success: true }) })
      mocked.draftPut.mockResolvedValue({ json: async () => ({ success: true, updated_at: 6 }) })
    })

    async function editAndSubmit(changes: Record<string, unknown>, isDraftContext = false) {
      const { result } = renderEditor({ entryId, isDraftContext })
      await waitFor(() => expect(result.current.formData.title).toBe(isDraftContext ? "Draft" : "Live"))
      for (const [alias, value] of Object.entries(changes)) act(() => result.current.handleInputChange(alias, value))
      await act(async () => result.current.handleSubmit(submitEvent))
      const write = isDraftContext ? mocked.draftPut : mocked.update
      return (write.mock.calls[0][0] as { json: Record<string, unknown> }).json
    }

    it.each([false, true])("leaves untouched masked fields out of the write (draft: %s)", async (isDraftContext) => {
      const sent = await editAndSubmit({ title: "New" }, isDraftContext)

      expect(sent.title).toBe("New")
      expect(sent).not.toHaveProperty("internal_note")
      expect(sent).not.toHaveProperty("view_count")
    })

    it("sends a masked field the user replaced", async () => {
      const sent = await editAndSubmit({ internal_note: "Rewritten" })

      expect(sent.internal_note).toBe("Rewritten")
    })
  })

  describe("when the server data changes under an open form", () => {
    // React Query tells its observers on a later tick by default: deliver inside `act`, so an assertion that the
    // form did NOT change is made after the hook has seen the new data.
    beforeEach(() => notifyManager.setScheduler((notify) => notify()))
    afterEach(() => notifyManager.setScheduler((notify) => setTimeout(notify, 0)))

    function serveLive(title: string, updatedAt: number) {
      mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data: { title }, status: "published", updated_at: updatedAt }) })
    }

    async function liveEditor() {
      serveLive("Live", 1)
      mocked.update.mockResolvedValue({ json: async () => ({ success: true }) })
      const hook = renderEditor({ entryId })
      await waitFor(() => expect(hook.result.current.formData.title).toBe("Live"))
      return hook
    }

    const refetch = () => act(async () => { await client.refetchQueries() })

    function sentVersion(call: number): unknown {
      return (mocked.update.mock.calls[call][1] as { headers: Record<string, string> }).headers["If-Match"]
    }

    it("keeps what the user typed, and saves it against the version the form opened with", async () => {
      const { result } = await liveEditor()
      act(() => result.current.handleInputChange("title", "Typed"))
      serveLive("Colleague", 2)

      await refetch()

      expect(result.current.formData.title).toBe("Typed")
      await act(async () => result.current.handleSubmit(submitEvent))
      expect(sentVersion(0)).toBe("1")
    })

    it("follows the newer data, version included, while nothing was changed", async () => {
      const { result } = await liveEditor()
      serveLive("Colleague", 2)

      await refetch()

      await waitFor(() => expect(result.current.formData.title).toBe("Colleague"))
      await act(async () => result.current.handleSubmit(submitEvent))
      expect(sentVersion(0)).toBe("2")
    })

    it("keeps the form on screen when a background refetch fails", async () => {
      const { result } = await liveEditor()
      act(() => result.current.handleInputChange("title", "Typed"))
      mocked.entryGet.mockRejectedValue(new Error("Failed to fetch"))

      await refetch()

      expect(result.current.errorEntry).toBeNull()
      expect(result.current.formData.title).toBe("Typed")
    })

    it("loads the latest entry and its version when the save conflict action is selected", async () => {
      const { result } = await liveEditor()
      mocked.update.mockRejectedValueOnce(new ApiError(409, { type: "https://beechcms.dev/problems/content-update-conflict" }))
      act(() => result.current.handleInputChange("title", "Typed"))
      await act(async () => result.current.handleSubmit(submitEvent))
      serveLive("Colleague", 2)
      const recover = conflictAction()

      await act(async () => { recover() })

      await waitFor(() => expect(result.current.formData.title).toBe("Colleague"))
      await act(async () => result.current.handleSubmit(submitEvent))
      expect(sentVersion(1)).toBe("2")
    })
  })

  describe("opening a draft", () => {
    function serveEntryWithDraft() {
      mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data: { title: "Live" }, status: "published", has_pending_draft: true }) })
    }

    it("stays loading, without the live values, until the draft arrives", async () => {
      serveEntryWithDraft()
      let answer: (value: unknown) => void = () => {}
      mocked.draftGet.mockReturnValue(new Promise((resolve) => { answer = resolve }))
      const { result } = renderEditor({ entryId, isDraftContext: true })
      // Only known from the live entry: the entry is in, the draft is not.
      await waitFor(() => expect(result.current.hasPendingDraftNotice).toBe(true))

      expect(result.current.isLoadingEntry).toBe(true)
      expect(result.current.formData.title).toBeUndefined()
      await act(async () => answer({ json: async () => ({ data: { title: "Draft" } }) }))
      await waitFor(() => expect(result.current.formData.title).toBe("Draft"))
      expect(result.current.isLoadingEntry).toBe(false)
    })

    it("shows the error instead of the form when the draft cannot be read", async () => {
      serveEntryWithDraft()
      mocked.draftGet.mockRejectedValue(new ApiError(500, {}))

      const { result } = renderEditor({ entryId, isDraftContext: true })

      await waitFor(() => expect(result.current.errorEntry).not.toBeNull())
      expect(result.current.isLoadingEntry).toBe(false)
      expect(result.current.formData.title).toBeUndefined()
    })

    it("opens on the live values when the entry has no draft", async () => {
      serveEntryWithDraft()
      mocked.draftGet.mockRejectedValue(new ApiError(404, { type: "https://beechcms.dev/problems/draft-not-found" }))

      const { result } = renderEditor({ entryId, isDraftContext: true })

      await waitFor(() => expect(result.current.formData.title).toBe("Live"))
      expect(result.current.errorEntry).toBeNull()
    })
  })

  describe("when the content type changes under a new entry", () => {
    beforeEach(() => {
      notifyManager.setScheduler((notify) => notify())
      mocked.create.mockResolvedValue({ json: async () => ({ id: entryId }) })
    })
    afterEach(() => notifyManager.setScheduler((notify) => setTimeout(notify, 0)))

    /** The `posts` seed as a saved layout or a new field would answer it. */
    function changedPosts(extraBranches: object[] = []) {
      return CANONICAL_SEEDS.map((seed) => seed.slug !== "posts" ? seed : {
        ...seed,
        label: "Posts, edited",
        branches: [...seed.branches, ...extraBranches],
      })
    }

    async function typedForm(props: Partial<UseEntryEditorDialogProps> = {}) {
      const hook = renderEditor(props)
      await waitFor(() => expect(hook.result.current.formData).toHaveProperty("title"))
      act(() => hook.result.current.handleInputChange("internal_note", "Typed"))
      return hook
    }

    async function refetchSchema(seeds: unknown, hook: Awaited<ReturnType<typeof typedForm>>) {
      mocked.schema.mockResolvedValue({ json: async () => seeds })
      await act(async () => { await client.refetchQueries() })
      await waitFor(() => expect(hook.result.current.seed?.label).toBe("Posts, edited"))
    }

    it("keeps what was typed, and the slug of the values it opened with", async () => {
      const hook = await typedForm({ defaultValues: { title: "From opening" } })

      await refetchSchema(changedPosts(), hook)

      expect(hook.result.current.formData.internal_note).toBe("Typed")
      await act(async () => hook.result.current.handleSubmit(submitEvent))
      expect((mocked.create.mock.calls[0][0] as { json: Record<string, unknown> }).json).toMatchObject({
        slug: "from-opening",
        title: "From opening",
        internal_note: "Typed",
      })
    })

    it("adds the default of a new field and nothing else", async () => {
      const hook = await typedForm()

      await refetchSchema(changedPosts([{ id: "br_99", alias: "featured", label: "Featured", type: "boolean" }]), hook)

      expect(hook.result.current.formData).toMatchObject({ internal_note: "Typed", featured: false })
    })

    it("starts over when the values it opens with change", async () => {
      const hook = await typedForm({ defaultValues: { title: "First" } })

      hook.rerender({ defaultValues: { title: "Second" } })

      expect(hook.result.current.formData).toMatchObject({ title: "Second", internal_note: "" })
    })
  })

  it("drops the field errors of the live values when the form switches to the draft", async () => {
    mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data: { title: "Live" }, status: "published", has_pending_draft: true }) })
    mocked.update.mockRejectedValueOnce(new ApiError(400, { errors: [{ field: "title", message: "Invalid title" }] }))
    const hook = renderEditor({ entryId })
    await waitFor(() => expect(hook.result.current.formData.title).toBe("Live"))
    await act(async () => hook.result.current.handleSubmit(submitEvent))
    expect(hook.result.current.fieldErrors).toEqual({ title: "Invalid title" }) // precondition

    hook.rerender({ isDraftContext: true })

    await waitFor(() => expect(hook.result.current.formData.title).toBe("Draft"))
    expect(hook.result.current.fieldErrors).toEqual({})
  })

  describe("publishing a draft", () => {
    beforeEach(() => {
      mocked.draftPut.mockResolvedValue({ json: async () => ({ success: true, updated_at: 6 }) })
      mocked.publish.mockResolvedValue({ json: async () => ({ success: true }) })
    })

    it("saves unsaved edits to the draft before publishing it", async () => {
      const { result } = await editor()
      act(() => result.current.handleInputChange("title", "Typed"))

      await act(async () => result.current.handlePublishDraft())

      expect(mocked.draftPut).toHaveBeenCalledWith(expect.objectContaining({ json: expect.objectContaining({ title: "Typed" }) }), expect.anything())
      expect(mocked.publish.mock.invocationCallOrder[0]).toBeGreaterThan(mocked.draftPut.mock.invocationCallOrder[0])
    })

    it("publishes nothing when the unsaved edits cannot be saved", async () => {
      mocked.draftPut.mockRejectedValueOnce(new ApiError(400, { errors: [{ field: "title", message: "Invalid title" }] }))
      const { result } = await editor()
      act(() => result.current.handleInputChange("title", "Typed"))

      await act(async () => result.current.handlePublishDraft())

      expect(mocked.publish).not.toHaveBeenCalled()
      expect(result.current.fieldErrors.title).toBe("Invalid title")
      expect(onClose).not.toHaveBeenCalled()
    })

    it("publishes an untouched draft without writing it again", async () => {
      const { result } = await editor()

      await act(async () => result.current.handlePublishDraft())

      expect(mocked.publish).toHaveBeenCalledOnce()
      expect(mocked.draftPut).not.toHaveBeenCalled()
    })
  })

  describe("with a localized alt on the cover group", () => {
    const localizedSeeds = CANONICAL_SEEDS.map((seed) => ({
      ...seed,
      branches: seed.branches.map((branch) => branch.alias !== "cover" ? branch : {
        ...branch, fields: branch.fields!.map((sub) => (sub.alias === "alt" ? { ...sub, localized: true } : sub)),
      }),
    }))
    const image = "/api/media/tree.png"

    function serveEntry(alt: Record<string, string>, caption: string, updatedAt: number) {
      const data = { ...CANONICAL_ENTRIES[0].data, cover: { image, alt, caption } }
      mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data, status: "published", updated_at: updatedAt }) })
    }

    beforeEach(() => {
      mocked.schema.mockResolvedValue({ json: async () => localizedSeeds })
      mocked.settings.mockResolvedValue({ json: async () => ({ locales: ["it", "en"], defaultLocale: "it", defaultLanguage: "it" }) })
      mocked.draftPut.mockResolvedValue({ json: async () => ({ success: true, updated_at: 6 }) })
      serveEntry({ it: "Albero", en: "Tree" }, "Old", 1)
    })

    async function localizedEditor() {
      const hook = await editor()
      await waitFor(() => expect(hook.result.current.localization).toBeDefined())
      return hook
    }

    const submit = { preventDefault() {} } as SyntheticEvent<HTMLFormElement>

    function savedCover(call: number): unknown {
      return (mocked.draftPut.mock.calls[call][0] as { json: { cover: unknown } }).json.cover
    }

    it("sends only the English alt of cover when a draft is saved after an English alt edit", async () => {
      const { result } = await localizedEditor()
      act(() => result.current.handleInputChange("cover", { image, caption: "Old", alt: { it: "Albero", en: "Oak" } }))

      await act(async () => result.current.handleSubmit(submit))

      expect(savedCover(0)).toEqual({ image, caption: "Old", alt: { en: "Oak" } })
    })

    it("sends only what changed from the reloaded values on the save after a conflicted draft is reloaded", async () => {
      mocked.draftPut.mockRejectedValueOnce(new ApiError(409, { type: "https://beechcms.dev/problems/draft-save-conflict", detail }))
      const { result } = await localizedEditor()
      await act(async () => result.current.handleSubmit(submit))
      serveEntry({ it: "Quercia", en: "Oak" }, "New", 2)
      const recover = conflictAction()
      await act(async () => { recover() })
      await waitFor(() => expect(result.current.formData.cover).toMatchObject({ caption: "New" }))
      act(() => result.current.handleInputChange("cover", { image, caption: "New", alt: { it: "Quercia", en: "Holm oak" } }))

      await act(async () => result.current.handleSubmit(submit))

      expect(savedCover(1)).toEqual({ image, caption: "New", alt: { en: "Holm oak" } })
    })
  })
})
