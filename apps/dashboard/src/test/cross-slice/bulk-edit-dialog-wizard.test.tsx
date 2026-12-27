// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Bulk edit wizard: relation modes, value reset, closing rules and the failure report.
 * The dialog is the real one, so Escape and the close button behave as in the app.
 * Field filtering and the basic success and failure paths are in bulk-edit-dialog.test.tsx.
 */

import React, { use, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import type { Branch, Seed } from "@beechcms/core"

vi.mock("@/features/content-management", () => ({ useBulkUpdate: vi.fn() }))
vi.mock("@/lib/download-csv", () => ({ downloadCsv: vi.fn() }))

// The Radix listbox needs a real layout engine to open.
vi.mock("@/components/ui/select", () => {
  const SelectContext = React.createContext<(value: string) => void>(() => {})
  type Children = { children?: React.ReactNode }
  return {
    Select: ({ children, onValueChange }: Children & { onValueChange: (value: string) => void }) => (
      <SelectContext value={onValueChange}>{children}</SelectContext>
    ),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: ({ children }: Children) => <div>{children}</div>,
    SelectItem: function SelectItem({ children, value }: Children & { value: string }) {
      const select = use(SelectContext)
      return <button role="option" aria-selected={false} onClick={() => select(value)}>{children}</button>
    },
  }
})

// The real field editors are covered with the fields; here a text box or an id picker is enough.
vi.mock("@/components/fields", () => ({
  FieldDisplay: ({ value }: { value: unknown }) => <output>{String(value)}</output>,
  FieldEdit: ({ branch, value, onChange }: { branch: Branch; value: unknown; onChange: (next: unknown) => void }) =>
    Array.isArray(value) ? (
      <button onClick={() => onChange([...value, "tag-1"])}>pick {branch.alias}</button>
    ) : (
      <input
        aria-label={`field-${branch.alias}`}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value)}
      />
    ),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}))

import { BulkEditDialog } from "@/features/bulk-edit/bulk-edit-dialog"
import { useBulkUpdate } from "@/features/content-management"
import { downloadCsv } from "@/lib/download-csv"

const seed: Seed = {
  slug: "posts",
  label: "Post",
  labelPlural: "Posts",
  displayNameAlias: "title",
  allowDrafts: false,
  branches: [
    { alias: "title", label: "Title", type: "text" },
    { alias: "subtitle", label: "Subtitle", type: "text" },
    { alias: "related", label: "Related", type: "relation", multiple: true, targetSeed: "posts" },
  ] as Branch[],
}

describe("BulkEditDialog wizard", () => {
  const mutateAsync = vi.fn()
  const onOpenChange = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mutateAsync.mockReset()
    vi.mocked(useBulkUpdate).mockReturnValue({ mutateAsync, isPending: false } as unknown as ReturnType<typeof useBulkUpdate>)
  })

  /** The dialog as a list page mounts it: always rendered, `open` driven from outside. */
  function Host({ selectedIds }: { selectedIds: string[] }) {
    const [open, setOpen] = useState(true)
    return (
      <>
        <button onClick={() => setOpen(true)}>reopen</button>
        <BulkEditDialog
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next)
            setOpen(next)
          }}
          seed={seed}
          selectedIds={selectedIds}
          entryLabels={{ id1: "Item 1" }}
        />
      </>
    )
  }

  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
  const pickField = (name: string) => fireEvent.click(screen.getByRole("option", { name }))
  const type = (alias: string, value: string) =>
    fireEvent.change(screen.getByLabelText(`field-${alias}`), { target: { value } })
  const apply = () => click(/^bulkEdit\.apply/)

  /** Fills the title and applies it, stopping wherever the request leaves the wizard. */
  function applyTitle() {
    pickField("Title")
    type("title", "New Title")
    click("common.next")
    apply()
  }

  it("switching field drops the value typed for the previous one", () => {
    render(<Host selectedIds={["id1"]} />)
    pickField("Title")
    type("title", "Belongs to title")

    pickField("Subtitle")

    expect(screen.getByLabelText("field-subtitle")).toHaveValue("")
  })

  it.each(["add", "remove"])("%s with no relation picked cannot be reviewed", (mode) => {
    render(<Host selectedIds={["id1"]} />)
    pickField("Related")

    click(`bulkEdit.mode.${mode}`)

    expect(screen.getByRole("button", { name: "common.next" })).toBeDisabled()
  })

  it("replace with no relation picked can be reviewed and warns that it clears the field", () => {
    render(<Host selectedIds={["id1"]} />)
    pickField("Related")

    click("common.next")

    expect(screen.getByText('bulkEdit.willClear {"field":"Related"}')).toBeInTheDocument()
  })

  it.each(["replace", "add", "remove"])("sends the relation ids with the %s mode", async (mode) => {
    mutateAsync.mockResolvedValueOnce({ updated: 1, failed: [] })
    render(<Host selectedIds={["id1"]} />)
    pickField("Related")
    click(`bulkEdit.mode.${mode}`)
    click("pick related")
    click("common.next")

    apply()

    await screen.findByText(/^bulkEdit\.successAll/)
    expect(mutateAsync).toHaveBeenCalledWith({ ids: ["id1"], fields: { related: { mode, value: ["tag-1"] } } })
  })

  it("choosing the relation field again starts over in replace mode with nothing picked", async () => {
    mutateAsync.mockResolvedValueOnce({ updated: 1, failed: [] })
    render(<Host selectedIds={["id1"]} />)
    pickField("Related")
    click("bulkEdit.mode.add")
    click("pick related")
    pickField("Title")

    pickField("Related")

    expect(screen.getByRole("button", { name: "bulkEdit.mode.replace" })).toHaveAttribute("aria-pressed", "true")
    click("common.next")
    apply()
    await screen.findByText(/^bulkEdit\.successAll/)
    expect(mutateAsync).toHaveBeenCalledWith({ ids: ["id1"], fields: { related: { mode: "replace", value: [] } } })
  })

  it("names five entries, falling back to the id, and counts the rest", () => {
    render(<Host selectedIds={["id1", "id2", "id3", "id4", "id5", "id6", "id7"]} />)
    pickField("Title")

    click("common.next")

    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Item 1", "id2", "id3", "id4", "id5", 'bulkEdit.andMore {"count":2}',
    ])
  })

  it("shows progress and cannot be dismissed while the request runs", () => {
    mutateAsync.mockReturnValueOnce(new Promise(() => {}))
    render(<Host selectedIds={["id1"]} />)
    applyTitle()

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })

    expect(screen.getByText("bulkEdit.executing")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it("Cancel closes the dialog without writing", () => {
    render(<Host selectedIds={["id1"]} />)

    click("common.action.cancel")

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it("reopening after an unfinished edit starts from an empty form", () => {
    render(<Host selectedIds={["id1"]} />)
    pickField("Title")
    type("title", "Abandoned")
    click("common.next")
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })

    click("reopen")

    expect(screen.getByRole("button", { name: "common.next" })).toBeDisabled()
    expect(screen.queryByLabelText("field-title")).not.toBeInTheDocument()
  })

  it("reopening after a result shows the form again, not the old result", async () => {
    mutateAsync.mockResolvedValueOnce({ updated: 1, failed: [] })
    render(<Host selectedIds={["id1"]} />)
    applyTitle()
    await screen.findByText(/^bulkEdit\.successAll/)
    click("common.action.close")

    click("reopen")

    expect(screen.getByRole("button", { name: "common.next" })).toBeDisabled()
    expect(screen.queryByText(/^bulkEdit\.successAll/)).not.toBeInTheDocument()
  })

  it("the failure report lists the id, type and detail of each failed entry", async () => {
    mutateAsync.mockResolvedValueOnce({
      updated: 1,
      failed: [{ id: "id2", problem: { status: 422, type: "validation-failed", detail: "Title is too long" } }],
    })
    render(<Host selectedIds={["id1", "id2"]} />)
    applyTitle()
    await screen.findByText("id2: Title is too long")

    click("bulkEdit.downloadReport")

    expect(downloadCsv).toHaveBeenCalledWith("bulk-edit-failures-posts.csv", [
      ["id", "type", "detail"],
      ["id2", "validation-failed", "Title is too long"],
    ])
  })
})
