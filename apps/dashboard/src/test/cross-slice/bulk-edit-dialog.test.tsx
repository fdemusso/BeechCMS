// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import React, { use } from "react"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import type { Branch, Seed } from "@beechcms/core"

// ── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("@/features/content-management", () => ({
  useBulkUpdate: vi.fn(),
}))

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: any) => (open ? <dialog open>{children}</dialog> : null),
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
}))

// Make Select forward onValueChange when a SelectItem is clicked
vi.mock("@/components/ui/select", () => {
  const SelectContext = React.createContext<any>(null)

  function Select({ children, value, onValueChange }: any) {
    return (
      <SelectContext.Provider value={{ value, onValueChange }}>
        <div data-testid="select" data-value={value}>{children}</div>
      </SelectContext.Provider>
    )
  }
  function SelectTrigger({}: any) {
    return <input aria-expanded={false} aria-controls="select-listbox" readOnly />
  }
  function SelectValue({ placeholder }: any) {
    return <span>{placeholder}</span>
  }
  function SelectContent({ children }: any) {
    return <div id="select-listbox" role="listbox">{children}</div>
  }
  function SelectItem({ children, value }: any) {
    const ctx = use(SelectContext)
    return (
      <button role="option" aria-selected={false} data-value={value} onClick={() => ctx?.onValueChange(value)}>
        {children}
      </button>
    )
  }

  return { Select, SelectTrigger, SelectValue, SelectContent, SelectItem }
})

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled }: any) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}))

vi.mock("@/components/ui/progress", () => ({
  Progress: () => <progress />,
}))

vi.mock("@/components/ui/label", () => ({
  Label: ({ children }: any) => <span>{children}</span>,
}))

vi.mock("@/components/fields", () => ({
  FieldDisplay: ({ value }: any) => <output>{String(value)}</output>,
  FieldEdit: ({ branch, value, onChange }: any) => (
    <input
      aria-label={`field-${branch.alias}`}
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, params?: any) => {
      const map: Record<string, string> = {
        "bulkEdit.title": `Edit ${params?.count} entries`,
        "bulkEdit.pickField": "Choose a field to update",
        "bulkEdit.confirm": `Update ${params?.count} entries?`,
        "bulkEdit.executing": "Updating…",
        "bulkEdit.successAll": `${params?.count} entries updated`,
        "bulkEdit.successPartial": `${params?.updated} of ${params?.total} updated. ${params?.failed} failed.`,
        "bulkEdit.downloadReport": "Download failure report",
        "bulkEdit.mode.replace": "Replace",
        "bulkEdit.mode.add": "Add",
        "bulkEdit.mode.remove": "Remove",
        "common.action.cancel": "Cancel",
        "common.action.confirm": "Confirm",
        "common.action.back": "Back",
        "common.action.close": "Close",
        "common.next": "Next",
        "bulkEdit.field": "Field",
        "bulkEdit.apply": `Update ${params?.count} entries now`,
        "bulkEdit.willClear": `This empties ${params?.field}`,
        "bulkEdit.requestFailed": "Request failed",
      }
      return map[key] ?? key
    },
  }),
}))

// ── SUT ──────────────────────────────────────────────────────────────────────

import { BulkEditDialog } from "@/features/bulk-edit/bulk-edit-dialog"
import { useBulkUpdate } from "@/features/content-management"

const mockSeed: Seed = {
  slug: "posts",
  label: "Post",
  labelPlural: "Posts",
  displayNameAlias: "title",
  allowDrafts: false,
  branches: [
    { alias: "title", label: "Title", type: "text" },
    { alias: "hidden_field", label: "Hidden", type: "text", policies: { visibility: "hidden" } },
    { alias: "secret_field", label: "Secret", type: "text", policies: { privacy: "encrypt" } },
    { alias: "localized_field", label: "Localized", type: "text", localized: true },
    { alias: "cover", label: "Cover", type: "group", fields: [{ alias: "alt", label: "Alt", type: "text", localized: true }] },
  ] as Branch[],
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function renderDialog(open = true, selectedIds = ["id1", "id2"]) {
  return render(
    <BulkEditDialog
      open={open}
      onOpenChange={vi.fn()}
      seed={mockSeed}
      selectedIds={selectedIds}
      entryLabels={{ id1: "Item 1", id2: "Item 2" }}
    />
  )
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("BulkEditDialog", () => {
  let mockMutateAsync: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockMutateAsync = vi.fn()
    vi.mocked(useBulkUpdate).mockReturnValue({
      mutateAsync: mockMutateAsync,
      isPending: false,
    } as any)
  })

  it("renders the step-1 dialog when open=true", () => {
    renderDialog()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(screen.getByText("Edit 2 entries")).toBeInTheDocument()
    expect(screen.getByText("Field")).toBeInTheDocument()
  })

  it("does not render when open=false", () => {
    renderDialog(false)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("Next is disabled until a field is selected", () => {
    renderDialog()

    const next = screen.getByRole("button", { name: "Next" })

    expect(next).toBeDisabled()
  })

  it("does not offer a group with a localized sub-field in the field picker", () => {
    renderDialog()

    const labels = screen.getAllByRole("option").map((option) => option.textContent)

    expect(labels).toContain("Title")
    expect(labels).not.toContain("Cover")
  })

  it("only shows bulk-editable fields in the listbox (no hidden/encrypted)", () => {
    renderDialog()
    const options = screen.getAllByRole("option")
    const labels = options.map(o => o.textContent)
    expect(labels).toContain("Title")
    expect(labels).not.toContain("Hidden")
    expect(labels).not.toContain("Secret")
  })

  it("does not offer a localized field in the field picker", () => {
    renderDialog()
    const options = screen.getAllByRole("option")
    const labels = options.map(o => o.textContent)
    expect(labels).not.toContain("Localized")
    expect(labels).toContain("Title")
  })

  const review = (value: string) => {
    fireEvent.click(screen.getByRole("option", { name: "Title" }))
    fireEvent.change(screen.getByLabelText("field-title"), { target: { value } })
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
  }
  const apply = () => fireEvent.click(screen.getByRole("button", { name: "Update 2 entries now" }))

  it("shows the value editor next to the field picker once a field is selected", () => {
    renderDialog()

    fireEvent.click(screen.getByRole("option", { name: "Title" }))

    expect(screen.getByLabelText("field-title")).toBeInTheDocument()
    expect(screen.getByRole("listbox")).toBeInTheDocument()
  })

  it("states the new value and the entry names before writing", () => {
    renderDialog()

    review("New Title")

    expect(screen.getByRole("status")).toHaveTextContent("New Title")
    expect(screen.getByText("Item 1")).toBeInTheDocument()
    expect(screen.getByText("Item 2")).toBeInTheDocument()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it("warns that an empty value clears the field", () => {
    renderDialog()

    review("")

    expect(screen.getByText("This empties Title")).toBeInTheDocument()
  })

  it("Back from the confirmation returns to the form with the value kept", () => {
    renderDialog()
    review("New Title")

    fireEvent.click(screen.getByRole("button", { name: "Back" }))

    expect(screen.getByLabelText("field-title")).toHaveValue("New Title")
  })

  it("calls bulkUpdate with correct payload and shows success", async () => {
    mockMutateAsync.mockResolvedValueOnce({ updated: 2, failed: [] })
    renderDialog()
    review("New Title")

    apply()

    await waitFor(() => expect(screen.getByText("2 entries updated")).toBeInTheDocument())
    expect(mockMutateAsync).toHaveBeenCalledWith({ ids: ["id1", "id2"], fields: { title: "New Title" } })
  })

  it("names the failed entry and offers the report", async () => {
    mockMutateAsync.mockResolvedValueOnce({
      updated: 1,
      failed: [{ id: "id2", problem: { status: 422, type: "error", detail: "Validation failed" } }],
    })
    renderDialog()
    review("New Title")

    apply()

    await waitFor(() => expect(screen.getByText("Item 2: Validation failed")).toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Download failure report" })).toBeInTheDocument()
  })

  it("handles API throw by mapping all entries to failed", async () => {
    mockMutateAsync.mockRejectedValueOnce(new Error("Network failure"))
    renderDialog()
    review("New Title")

    apply()

    await waitFor(() => expect(screen.getByText("Item 1: Request failed")).toBeInTheDocument())
    expect(screen.getByText("Item 2: Request failed")).toBeInTheDocument()
  })
})
