// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** What the editor shows around its fields: the title and the submit button, for each way it can be opened. */

import { beforeEach, describe, expect, it, vi } from "vitest"

const mocked = vi.hoisted(() => ({ schema: vi.fn(), settings: vi.fn(), entryGet: vi.fn(), update: vi.fn(), draftGet: vi.fn() }))
vi.mock("@/lib/rpc", () => ({
  rpc: {
    api: {
      schema: { $get: mocked.schema },
      settings: { $get: mocked.settings },
      content: { ":slug": { ":id": { $get: mocked.entryGet, $put: mocked.update, draft: { $get: mocked.draftGet } } } },
    },
  },
}))
vi.mock("@/features/shared/hooks/use-permissions", () => ({
  usePermissions: () => ({ can: () => true, canAnywhere: () => true, canGlobally: () => true, effective: {} }),
}))
vi.mock("@/features/backrefs", () => ({ ReferencedByPanel: () => null }))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { fireEvent, render, screen } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import { CANONICAL_ENTRIES, CANONICAL_SEEDS } from "@beechcms/testing"
import { FieldsProvider, type FieldsContextType } from "@/components/fields/context"
import { TooltipProvider } from "@/components/ui/tooltip"
import { EntryEditorDialog, type EntryEditorDialogProps } from "../../entry-editor-dialog"

const entryId = "550e8400-e29b-41d4-a716-446655440000"
const { label } = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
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
const template = { name: "Weekly", values: {}, showsConfidential: true, onSubmit: vi.fn() }

describe("EntryEditorDialog title and submit button", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.schema.mockResolvedValue({ json: async () => CANONICAL_SEEDS })
    mocked.settings.mockResolvedValue({ json: async () => ({}) })
    mocked.entryGet.mockResolvedValue({ json: async () => ({ id: entryId, data: CANONICAL_ENTRIES[0].data, status: "published", updated_at: 1 }) })
    mocked.draftGet.mockResolvedValue({ json: async () => ({ data: { title: "Draft" }, updated_at: 2 }) })
  })

  function renderDialog(props: Partial<EntryEditorDialogProps>) {
    const dialog = <EntryEditorDialog schemaSlug="posts" entryId={undefined} isDraftContext={false} open onClose={vi.fn()} {...props} />
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <FieldsProvider value={fieldsConfig}>
          <TooltipProvider><RouterProvider router={createMemoryRouter([{ path: "/", element: dialog }])} /></TooltipProvider>
        </FieldsProvider>
      </QueryClientProvider>,
    )
  }

  it.each<[string, Partial<EntryEditorDialogProps>, string, string]>([
    ["a new entry", {}, "Create", `New ${label}`],
    ["a new entry in the drafts", { isDraftContext: true }, "Save draft", `New ${label}`],
    ["an existing entry", { entryId }, "Save", `Edit ${label}`],
    ["the draft of an entry", { entryId, isDraftContext: true }, "Save draft", `Edit ${label}`],
    ["a new template", { templateMode: { ...template, isExisting: false } }, "Save template", `New ${label} template`],
    ["an existing template", { templateMode: { ...template, isExisting: true } }, "Save template", `Edit ${label} template`],
  ])("names them after what is open: %s", async (_opened, props, submit, title) => {
    renderDialog(props)

    const button = await screen.findByRole("button", { name: submit })

    expect(button).toBeEnabled()
    expect(button.querySelector("svg")).toBeNull()
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument()
  })

  it("shows a spinner on a disabled button while the entry is being saved", async () => {
    mocked.update.mockReturnValue(new Promise(() => {}))
    renderDialog({ entryId })

    fireEvent.click(await screen.findByRole("button", { name: "Save" }))

    const button = await screen.findByRole("button", { name: "Saving..." })
    expect(button).toBeDisabled()
    expect(button.querySelector("svg")).toHaveClass("animate-spin")
  })
})
