// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"

vi.mock("@/features/content-management", () => ({ useContentEntry: vi.fn(), useDraftEntry: vi.fn() }))
vi.mock("@/features/schema", () => ({
  useSchema: () => ({
    data: [
      {
        slug: "posts",
        label: "Post",
        displayNameAlias: "title",
        branches: [{ id: "br_01", alias: "title", label: "Title", type: "text" }],
      },
    ],
  }),
}))
vi.mock("@/components/fields", () => ({
  FieldDisplay: ({ value }: { value: unknown }) => <span>{String(value)}</span>,
}))

import { useContentEntry, useDraftEntry } from "@/features/content-management"
import { DraftDiffSheet } from "@/features/drafts/components/draft-diff-sheet"

function mockVersions(current: Record<string, unknown>, draft: Record<string, unknown>) {
  vi.mocked(useContentEntry).mockReturnValue({ data: { data: current } } as unknown as ReturnType<typeof useContentEntry>)
  vi.mocked(useDraftEntry).mockReturnValue({ data: { data: draft, updated_at: 1 } } as unknown as ReturnType<typeof useDraftEntry>)
}

describe("DraftDiffSheet", () => {
  beforeEach(() => vi.clearAllMocks())

  it("shows the current and the draft value of a changed field", () => {
    mockVersions({ title: "Old title" }, { title: "New title" })

    render(<DraftDiffSheet seedSlug="posts" id="p1" title="Old title" onClose={vi.fn()} />)

    expect(screen.getByRole("heading", { name: "Title" })).toBeInTheDocument()
    expect(screen.getByText("Old title")).toBeInTheDocument()
    expect(screen.getByText("New title")).toBeInTheDocument()
  })

  it("says so when the draft changes nothing", () => {
    mockVersions({ title: "Same" }, { title: "Same" })

    render(<DraftDiffSheet seedSlug="posts" id="p1" title="Same" onClose={vi.fn()} />)

    expect(screen.getByText("The draft matches the current version.")).toBeInTheDocument()
  })
})
