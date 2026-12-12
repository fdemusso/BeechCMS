// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  browserProps: null as null | { location: unknown; onUploadFiles?: unknown },
}))

vi.mock("@/features/shared", () => ({
  usePermissions: () => ({ canGlobally: (permission: string) => state.permissions.has(permission), isLoading: false }),
}))
vi.mock("@/features/navigation", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageBody: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageHeader: ({ title, actions }: { title: ReactNode; actions?: ReactNode }) => (
    <header>
      <h1>{title}</h1>
      {actions}
    </header>
  ),
  PageShellLoading: () => <div>loading</div>,
}))
vi.mock("@/features/media-library", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/media-library")>()),
  MediaLibraryBrowser: (props: { location: unknown; onUploadFiles?: unknown }) => {
    state.browserProps = props
    return <div data-testid="browser" />
  },
  MediaStorageMeter: () => <div data-testid="storage-meter" />,
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}))

import { MediaLibraryPage } from "./media-library"

const FOLDER_ID = "7d1c2b3a-4e5f-4a6b-8c9d-0e1f2a3b4c5d"

function renderPage(url = "/media-library") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <MediaLibraryPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("MediaLibraryPage", () => {
  beforeEach(() => {
    state.permissions = new Set()
    state.browserProps = null
  })

  it("renders the denied state and no Upload button without media:read", () => {
    state.permissions = new Set(["media:upload"])

    renderPage()

    expect(screen.getByText("mediaLibrary.page.denied.title")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "mediaLibrary.upload.button" })).not.toBeInTheDocument()
    expect(screen.queryByTestId("browser")).not.toBeInTheDocument()
  })

  it("renders the storage meter for a view_analytics holder", () => {
    state.permissions = new Set(["media:read", "view_analytics"])

    renderPage()

    expect(screen.getByTestId("storage-meter")).toBeInTheDocument()
  })

  it("renders no storage meter without view_analytics", () => {
    state.permissions = new Set(["media:read"])

    renderPage()

    expect(screen.queryByTestId("storage-meter")).not.toBeInTheDocument()
  })

  it("renders no Upload button and passes no onUploadFiles with media:read but without media:upload", () => {
    state.permissions = new Set(["media:read"])

    renderPage()

    expect(screen.queryByRole("button", { name: "mediaLibrary.upload.button" })).not.toBeInTheDocument()
    expect(state.browserProps?.onUploadFiles).toBeUndefined()
  })

  it("renders the Upload button and passes onUploadFiles with media:upload", () => {
    state.permissions = new Set(["media:read", "media:upload"])

    renderPage()

    expect(screen.getByRole("button", { name: "mediaLibrary.upload.button" })).toBeInTheDocument()
    expect(state.browserProps?.onUploadFiles).toBeTypeOf("function")
  })

  it("passes ?folder=<id>&q=logo to the browser as the parsed location", () => {
    state.permissions = new Set(["media:read"])

    renderPage(`/media-library?folder=${FOLDER_ID}&q=logo`)

    expect(state.browserProps?.location).toEqual({
      folderId: FOLDER_ID,
      allFolders: false,
      search: "logo",
      type: null,
      sort: "date",
      order: "desc",
      unused: false,
    })
  })
})
