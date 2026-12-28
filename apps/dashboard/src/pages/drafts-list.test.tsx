// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

const mocked = vi.hoisted(() => ({ drafts: vi.fn(), schema: vi.fn(), publish: vi.fn() }))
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
  usePermissions: () => ({ can: () => true, canAnywhere: () => true, canGlobally: () => true, effective: {} }),
}))
vi.mock("@/features/navigation", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageBody: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageHeader: ({ title }: { title: ReactNode }) => <h1>{title}</h1>,
}))
vi.mock("@/features/content-toolbar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/content-toolbar")>()),
  ContentToolbar: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("react-i18next", () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t, i18n: { language: "en" } }) }
})

import { CANONICAL_SEEDS } from "@beechcms/testing"
import { toast } from "sonner"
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

describe("DraftsListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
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
    const router = createMemoryRouter([
      { path: "/drafts", element: <DraftsListPage /> },
      { path: "/content/:slug/:id", element: <p>editor</p> },
    ], { initialEntries: ["/drafts"] })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>)
    await userEvent.click(await screen.findByRole("button", { name: "common.openMenu" }))

    await userEvent.click(await screen.findByRole("menuitem", { name: "drafts.actions.publish" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("drafts.incomplete", expect.anything()))
    const action = vi.mocked(toast.error).mock.calls[0][1]?.action as unknown as { onClick: () => void }
    action.onClick()
    expect(await screen.findByText("editor")).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/content/posts/${DRAFT.id}`)
  })
})
