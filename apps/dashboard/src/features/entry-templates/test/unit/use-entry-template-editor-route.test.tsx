// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { act, render, screen } from "@testing-library/react"
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom"
import {
  ENTRY_TEMPLATE_EDITOR_PATH,
  useEntryTemplateEditorRoute,
  type EntryTemplateEditorRoute,
} from "../../hooks/use-entry-template-editor-route"

const TEMPLATE_ID = "5c1e8a40-7d2b-4f63-9a0e-3b4d5c6e7f81"

/** Mounts the hook under the two routes the app registers, and exposes its latest value. */
function mountAt(initialEntry: string) {
  const captured: { route: EntryTemplateEditorRoute | null } = { route: null }
  function Probe() {
    captured.route = useEntryTemplateEditorRoute("posts")
    const location = useLocation()
    return <output data-testid="location">{`${location.pathname}${location.search}`}</output>
  }
  const router = createMemoryRouter(
    [
      { path: ENTRY_TEMPLATE_EDITOR_PATH, element: <Probe /> },
      { path: "/content/:slug", element: <Probe /> },
    ],
    { initialEntries: [initialEntry] }
  )
  render(<RouterProvider router={router} />)
  return captured
}

describe("useEntryTemplateEditorRoute", () => {
  it("openNew goes to /content/posts/entry-templates/new, keeps the search, and targets a new template", async () => {
    const captured = mountAt("/content/posts?folder=news")

    await act(async () => captured.route?.openNew())

    expect(screen.getByTestId("location").textContent).toBe("/content/posts/entry-templates/new?folder=news")
    expect(captured.route?.open).toBe(true)
    expect(captured.route?.target).toEqual({ templateId: undefined })
  })

  it("openEdit goes to the template's path and targets its id", async () => {
    const captured = mountAt("/content/posts")

    await act(async () => captured.route?.openEdit(TEMPLATE_ID))

    expect(screen.getByTestId("location").textContent).toBe(`/content/posts/entry-templates/${TEMPLATE_ID}`)
    expect(captured.route?.open).toBe(true)
    expect(captured.route?.target).toEqual({ templateId: TEMPLATE_ID })
  })

  it("close returns to /content/posts with the search and reports the route closed", async () => {
    const captured = mountAt(`/content/posts/entry-templates/${TEMPLATE_ID}?folder=news`)

    await act(async () => captured.route?.close())

    expect(screen.getByTestId("location").textContent).toBe("/content/posts?folder=news")
    expect(captured.route?.open).toBe(false)
  })

  it("reports closed on another seed's template path", () => {
    const captured = mountAt(`/content/pages/entry-templates/${TEMPLATE_ID}`)

    expect(captured.route?.open).toBe(false)
    expect(captured.route?.target).toBeNull()
  })
})
