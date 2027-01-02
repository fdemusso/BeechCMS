// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

const mocked = vi.hoisted(() => ({ drafts: vi.fn(), schema: vi.fn(), publish: vi.fn(), can: vi.fn() }))
vi.mock("@/lib/rpc", () => ({
  rpc: {
    api: {
      schema: { $get: mocked.schema },
      content: {
        drafts: { $get: mocked.drafts },
        ":slug": { ":id": { draft: { publish: { $post: mocked.publish } } } },
      },
    },
  },
}))
vi.mock("@/features/shared/hooks/use-permissions", () => ({
  usePermissions: () => ({ can: mocked.can, canAnywhere: () => true, canGlobally: () => true, effective: {} }),
}))
vi.mock("@/features/navigation", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageBody: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageHeader: ({ title }: { title: ReactNode }) => <h1>{title}</h1>,
}))
vi.mock("@/features/content-toolbar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/content-toolbar")>()),
  ContentToolbar: ({ children, views, onCreate, canCreate }: ContentToolbarProps) => (
    <div>
      {views[0].enabledTools.includes("create") && <button onClick={onCreate} disabled={!canCreate}>toolbar create</button>}
      {children}
    </div>
  ),
}))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("react-i18next", () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t, i18n: { language: "en" } }) }
})

import { CANONICAL_SEEDS } from "@beechcms/testing"
import { toast } from "sonner"
import type { ContentToolbarProps } from "@/features/content-toolbar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ApiError } from "@/lib/http/api-error"
import { DraftsListPage } from "./drafts-list"

const DRAFT = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  seedSlug: "posts",
  seedLabel: "Post",
  title: "Blue shoe",
  updatedAt: 1713605000,
  lastModifiedBy: { name: "Ada", email: "" },
  hasPendingChanges: true,
}

const SEED = CANONICAL_SEEDS[0]
const draftSeed = (slug: string) => ({ ...SEED, slug, labelPlural: slug, allowDrafts: true })

function renderPage() {
  const router = createMemoryRouter([
    { path: "/drafts", element: <DraftsListPage /> },
    { path: "/content/:slug/create", element: <p>new entry</p> },
    { path: "/content/:slug/:id", element: <p>editor</p> },
  ], { initialEntries: ["/drafts"] })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={queryClient}><TooltipProvider><RouterProvider router={router} /></TooltipProvider></QueryClientProvider>)
  return router
}

describe("DraftsListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.can.mockReturnValue(true)
    mocked.drafts.mockResolvedValue({ json: async () => [DRAFT] })
    mocked.schema.mockResolvedValue({ json: async () => CANONICAL_SEEDS })
  })

  it("says that required fields are empty, and opens the draft from the message", async () => {
    mocked.publish.mockRejectedValueOnce(
      new ApiError(400, {
        type: "https://beechcms.dev/problems/content-validation-failed",
        errors: [{ field: "cover.alt", message: "Field 'cover.alt' is required to publish" }],
      }),
    )
    const router = renderPage()
    await userEvent.click(await screen.findByRole("button", { name: "common.openMenu" }))

    await userEvent.click(await screen.findByRole("menuitem", { name: "drafts.actions.publish" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("drafts.incomplete", expect.anything()))
    const action = vi.mocked(toast.error).mock.calls[0][1]?.action as unknown as { onClick: () => void }
    action.onClick()
    expect(await screen.findByText("editor")).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/content/posts/${DRAFT.id}`)
  })

  it("does not offer to create when the caller may not create entries of the only type with drafts", async () => {
    mocked.can.mockReturnValue(false)
    mocked.drafts.mockResolvedValue({ json: async () => [] })
    mocked.schema.mockResolvedValue({ json: async () => [draftSeed("posts")] })

    renderPage()

    expect(await screen.findByRole("button", { name: "toolbar create" })).toBeDisabled()
    expect(await screen.findByText("drafts.empty")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "drafts.actions.create" })).not.toBeInTheDocument()
  })

  it("has no create button when no type has drafts", async () => {
    mocked.drafts.mockResolvedValue({ json: async () => [] })
    mocked.schema.mockResolvedValue({ json: async () => [{ ...SEED, allowDrafts: false }] })

    renderPage()

    expect(await screen.findByText("drafts.empty")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /create/ })).not.toBeInTheDocument()
  })

  it("lets a caller who may create only one of the types choose it", async () => {
    mocked.can.mockImplementation((_permission: string, scope: string) => scope === "pages")
    mocked.schema.mockResolvedValue({ json: async () => [draftSeed("posts"), draftSeed("pages")] })
    const router = renderPage()
    const create = await screen.findByRole("button", { name: "toolbar create" })

    await userEvent.click(create)
    const refused = screen.getByRole("button", { name: "posts" })
    await userEvent.click(screen.getByRole("button", { name: "pages" }))

    expect(refused).toBeDisabled()
    expect(router.state.location.pathname).toBe("/content/pages/create")
  })
})
