// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { defineSeed } from "@beechcms/core"

vi.mock("../../api/transfer.api", () => ({ downloadExport: vi.fn(), readProblem: vi.fn() }))

import { downloadExport, readProblem } from "../../api/transfer.api"
import { ExportDialog } from "../../components/export-dialog"

const postsSeed = defineSeed({
  slug: "posts",
  label: "Posts",
  displayNameAlias: "title",
  branches: [{ id: "br_01", alias: "title", label: "Title", type: "text" }],
})

const peopleSeed = defineSeed({
  slug: "people",
  label: "People",
  displayNameAlias: "name",
  branches: [
    { id: "br_01", alias: "name", label: "Name", type: "text" },
    { id: "br_02", alias: "email", label: "Email", type: "text", policies: { classification: "confidential" } },
  ],
})

describe("ExportDialog", () => {
  beforeEach(() => vi.clearAllMocks())

  it("exports with the view's search and filters and closes", async () => {
    const onOpenChange = vi.fn()
    const filters = { title: { columnId: "title" } }
    vi.mocked(downloadExport).mockResolvedValueOnce()
    render(<ExportDialog open onOpenChange={onOpenChange} seed={postsSeed} search="bee" filters={filters} />)

    fireEvent.click(screen.getByRole("button", { name: "Download" }))

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(downloadExport).toHaveBeenCalledWith("posts", "csv", { search: "bee", filters, safe: false, includeConfidential: false })
  })

  it("asks for confidential fields only when the box is ticked", async () => {
    vi.mocked(downloadExport).mockResolvedValueOnce()
    render(<ExportDialog open onOpenChange={vi.fn()} seed={peopleSeed} />)

    fireEvent.click(screen.getByRole("checkbox", { name: "Include confidential fields" }))
    fireEvent.click(screen.getByRole("button", { name: "Download" }))

    await waitFor(() => expect(downloadExport).toHaveBeenCalledWith("people", "csv", expect.objectContaining({ includeConfidential: true })))
  })

  it("offers no confidential choice for a content type that has none", () => {
    render(<ExportDialog open onOpenChange={vi.fn()} seed={postsSeed} />)

    expect(screen.queryByRole("checkbox", { name: "Include confidential fields" })).not.toBeInTheDocument()
  })

  it("stays open and states the row cap when the export is too large", async () => {
    const onOpenChange = vi.fn()
    vi.mocked(downloadExport).mockRejectedValueOnce(new Error("413"))
    vi.mocked(readProblem).mockReturnValueOnce({
      type: "content-export-too-large",
      title: "Payload Too Large",
      status: 413,
      detail: "too large",
      errors: [{ field: "rows", expected: "<= 5000", received: "7000" }],
    })
    render(<ExportDialog open onOpenChange={onOpenChange} seed={postsSeed} />)

    fireEvent.click(screen.getByRole("button", { name: "Download" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/7000.*5000/)
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})
