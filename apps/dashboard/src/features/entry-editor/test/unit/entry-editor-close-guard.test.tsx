// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * The editor's unsaved-changes guard, with the real dialog in a real memory router. Hosts that keep the
 * dialog in local state change no route on close, so a suite that mocks `useBlocker` cannot see this.
 */

import { beforeEach, describe, expect, it, vi } from "vitest"

const mocked = vi.hoisted(() => ({ schema: vi.fn(), settings: vi.fn(), entryGet: vi.fn(), update: vi.fn(), draftGet: vi.fn(), discard: vi.fn() }))
vi.mock("@/lib/rpc", () => ({
  rpc: {
    api: {
      schema: { $get: mocked.schema },
      settings: { $get: mocked.settings },
      content: { ":slug": { ":id": { $get: mocked.entryGet, $put: mocked.update, draft: { $get: mocked.draftGet, $delete: mocked.discard } } } },
    },
  },
}))
vi.mock("@/features/shared/hooks/use-permissions", () => ({
  usePermissions: () => ({ can: () => true, canAnywhere: () => true, canGlobally: () => true, effective: {} }),
}))
vi.mock("@/features/backrefs", () => ({ ReferencedByPanel: () => null }))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { useState } from "react"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryRouter, RouterProvider, useNavigate, useParams } from "react-router-dom"
import { CANONICAL_ENTRIES, CANONICAL_SEEDS } from "@beechcms/testing"
import { FieldsProvider, type FieldsContextType } from "@/components/fields/context"
import { TooltipProvider } from "@/components/ui/tooltip"
import { EntryEditorDialog } from "../../entry-editor-dialog"

const entryId = "550e8400-e29b-41d4-a716-446655440000"
const savedTitle = String(CANONICAL_ENTRIES[0].data.title)
const PROMPT = "Unsaved changes"
// The canonical `posts` fields on screen are plain inputs; only the lookups the fields ask for are needed.
const fieldsConfig = {
  useSchema: () => ({ data: CANONICAL_SEEDS, isLoading: false }),
  useLocaleConfig: () => undefined,
  useCanBrowseMedia: () => false,
  fetchById: async () => ({ id: "", data: {} }),
  searchRelations: async () => [],
  queryKeys: { detail: () => ["detail"], lists: () => ["lists"] },
  components: { EntryEditorDialog, RichtextEditor: () => null, MediaPicker: () => null },
} as unknown as FieldsContextType

describe("EntryEditorDialog unsaved-changes guard", () => {
  let onClose: ReturnType<typeof vi.fn<() => void>>

  beforeEach(() => {
    vi.clearAllMocks()
    onClose = vi.fn<() => void>()
    mocked.schema.mockResolvedValue({ json: async () => CANONICAL_SEEDS })
    mocked.settings.mockResolvedValue({ json: async () => ({}) })
    mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data: CANONICAL_ENTRIES[0].data, status: "published", updated_at: 1 }) })
    mocked.update.mockResolvedValue({ json: async () => ({ success: true }) })
  })

  /** A host like the relation preview or the table widget: open and closed in its own state. */
  function LocalHost() {
    const [open, setOpen] = useState(true)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Reopen</button>
        <EntryEditorDialog schemaSlug="posts" entryId={entryId} isDraftContext={false} open={open} onClose={() => { onClose(); setOpen(false) }} />
      </>
    )
  }

  /** A host like the content list: closing changes the route. */
  function RouteHost() {
    const { id } = useParams()
    const navigate = useNavigate()
    return (
      <EntryEditorDialog schemaSlug="posts" entryId={entryId} isDraftContext={false} open={id !== undefined} onClose={() => { onClose(); navigate("/content") }} />
    )
  }

  async function renderHost(initial: string) {
    const router = createMemoryRouter(
      [
        { path: "/", element: <LocalHost /> },
        { path: "/content/:id?", element: <RouteHost /> },
        { path: "/elsewhere", element: <p>Elsewhere</p> },
      ],
      { initialEntries: [initial] },
    )
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <FieldsProvider value={fieldsConfig}><TooltipProvider><RouterProvider router={router} /></TooltipProvider></FieldsProvider>
      </QueryClientProvider>,
    )
    await screen.findByDisplayValue(savedTitle)
    return router
  }

  function typeTitle(value: string) {
    fireEvent.change(screen.getByDisplayValue(savedTitle), { target: { value } })
  }

  const closers = {
    "Esc": () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }),
    "the X": () => fireEvent.click(screen.getByRole("button", { name: "Close" })),
    "a click outside": () => {
      const overlay = document.querySelector('[data-slot="dialog-overlay"]')!
      fireEvent.pointerDown(overlay)
      fireEvent.pointerUp(overlay)
      fireEvent.click(overlay)
    },
  }

  it.each(Object.keys(closers) as (keyof typeof closers)[])("closing a changed form with %s asks first and keeps the edit", async (closer) => {
    await renderHost("/")
    typeTitle("Unsaved title")

    closers[closer]()

    expect(await screen.findByText(PROMPT)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Stay" }))
    expect(screen.getByDisplayValue("Unsaved title")).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("leaving from the prompt closes a locally hosted dialog once", async () => {
    await renderHost("/")
    typeTitle("Unsaved title")
    closers.Esc()

    fireEvent.click(await screen.findByRole("button", { name: "Exit without saving" }))

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument()
    expect(mocked.update).not.toHaveBeenCalled()
  })

  it("an unchanged form closes without a prompt", async () => {
    await renderHost("/")

    closers.Esc()

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument()
  })

  it("a successful save closes without a prompt", async () => {
    await renderHost("/")
    typeTitle("Saved title")

    fireEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument()
  })

  it("discarding a pending draft asks before it closes a changed live form", async () => {
    mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data: CANONICAL_ENTRIES[0].data, status: "published", updated_at: 1, has_pending_draft: true }) })
    mocked.draftGet.mockResolvedValue({ json: async () => ({ data: { title: "Pending" }, updated_at: 2 }) })
    mocked.discard.mockResolvedValue({ json: async () => ({ success: true }) })
    await renderHost("/")
    typeTitle("Unsaved title")
    fireEvent.click(screen.getByRole("button", { name: "Discard draft" }))

    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Discard draft" }))

    expect(await screen.findByText(PROMPT)).toBeInTheDocument()
    expect(mocked.discard).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("a dialog reopened after discarding starts clean and guards the next edit", async () => {
    await renderHost("/")
    typeTitle("Discarded title")
    closers.Esc()
    fireEvent.click(await screen.findByRole("button", { name: "Exit without saving" }))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByText("Reopen"))
    await screen.findByDisplayValue(savedTitle)
    typeTitle("Second edit")

    closers.Esc()

    expect(await screen.findByText(PROMPT)).toBeInTheDocument()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("a host that closes by changing route shows one prompt and lets the confirmed leave through", async () => {
    const router = await renderHost(`/content/${entryId}`)
    typeTitle("Unsaved title")
    closers.Esc()

    fireEvent.click(await screen.findByRole("button", { name: "Exit without saving" }))

    await waitFor(() => expect(router.state.location.pathname).toBe("/content"))
    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("a route change on a changed form is still held until confirmed", async () => {
    const router = await renderHost(`/content/${entryId}`)
    typeTitle("Unsaved title")

    await act(async () => { await router.navigate("/elsewhere") })

    expect(await screen.findByText(PROMPT)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/content/${entryId}`)
    fireEvent.click(screen.getByRole("button", { name: "Exit without saving" }))
    expect(await screen.findByText("Elsewhere")).toBeInTheDocument()
  })
})
