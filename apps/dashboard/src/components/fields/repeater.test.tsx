// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState, type ComponentProps } from "react"
import type { DragEndEvent } from "@dnd-kit/core"
import { beforeEach, describe, it, expect, vi } from "vitest"

vi.mock("@/lib/upload", () => ({ uploadFile: vi.fn() }))

// jsdom has no layout, so a pointer drag cannot be simulated: the handler is captured and called directly.
const dnd = vi.hoisted(() => ({ onDragEnd: undefined as ((event: DragEndEvent) => void) | undefined }))
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>()
  return {
    ...actual,
    DndContext: (props: ComponentProps<typeof actual.DndContext>) => {
      dnd.onDragEnd = props.onDragEnd
      return <actual.DndContext {...props} />
    },
  }
})

import { screen, fireEvent, waitFor, act, within } from "@testing-library/react"
import { renderWithFields } from "@/test/render-with-fields"
import { FieldEditRepeater } from "@/components/fields/edit/repeater"
import { BranchItemRow } from "@/components/fields/edit/repeater/repeater-branch-item"
import { GenericItemRow } from "@/components/fields/edit/repeater/repeater-generic-item"
import { RepeaterDisplay } from "@/components/fields/display/repeater"
import { getEditComponent, getDisplayComponent } from "@/components/fields"
import type { Branch } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import { uploadFile } from "@/lib/upload"

beforeEach(() => vi.clearAllMocks())

const repeaterBranch = {
  id: "br_branches",
  alias: "branches",
  label: "Branches",
  type: "repeater",
  repeater: { itemKind: "branch" },
} as unknown as Branch

const items: Branch[] = [
  { id: "br_01", alias: "title", label: "Title", type: "text" } as Branch,
  { id: "br_02", alias: "body", label: "Body", type: "richtext" } as Branch,
]

describe("FieldEditRepeater", () => {
  it("renders one row per item", () => {
    renderWithFields(<FieldEditRepeater branch={repeaterBranch} value={items} onChange={vi.fn()} />)
    expect(screen.getByText("title")).toBeInTheDocument()
    expect(screen.getByText("body")).toBeInTheDocument()
  })

  it("treats a non-array value as empty", () => {
    renderWithFields(<FieldEditRepeater branch={repeaterBranch} value={undefined} onChange={vi.fn()} />)
    expect(screen.queryByText("title")).not.toBeInTheDocument()
  })

  it("add appends a br_new_* branch via onChange", () => {
    const onChange = vi.fn()
    renderWithFields(<FieldEditRepeater branch={repeaterBranch} value={items} onChange={onChange} />)
    fireEvent.click(screen.getByRole("button", { name: /add item/i }))
    expect(onChange).toHaveBeenCalledTimes(1)
    const next = onChange.mock.calls[0][0] as Branch[]
    expect(next).toHaveLength(3)
    expect(next[2].id).toMatch(/^br_new_/)
    expect(next[2].alias).toBe("")
  })

  it("remove drops the targeted item", () => {
    const onChange = vi.fn()
    renderWithFields(<FieldEditRepeater branch={repeaterBranch} value={items} onChange={onChange} />)
    const removeButtons = screen.getAllByRole("button", { name: /remove item/i })
    fireEvent.click(removeButtons[0])
    expect(onChange).toHaveBeenCalledWith([items[1]])
  })

  it("renders a drag handle per row for reordering", () => {
    renderWithFields(<FieldEditRepeater branch={repeaterBranch} value={items} onChange={vi.fn()} />)
    expect(screen.getAllByRole("button", { name: /drag to reorder/i })).toHaveLength(items.length)
  })
})

describe("BranchItemRow", () => {
  const existingBranch = { id: "br_01", alias: "title", label: "Title", type: "text" } as Branch
  const newBranch = { id: "br_new_123", alias: "", label: "", type: "text" } as Branch

  it("calls onChange with the updated branch when editing the label", () => {
    const onChange = vi.fn()
    renderWithFields(
      <BranchItemRow
        branch={existingBranch}
        activeSeedsForRelation={[]}
        onChange={onChange}
        onRemove={vi.fn()}
      />
    )
    // Buttons in row order: drag-handle, collapsible-trigger, remove.
    fireEvent.click(screen.getAllByRole("button")[1])
    const labelInput = screen.getByDisplayValue("Title")
    fireEvent.change(labelInput, { target: { value: "Updated Title" } })
    expect(onChange).toHaveBeenCalledWith({ ...existingBranch, label: "Updated Title" })
  })

  it("alias and type inputs are read-only for an existing branch (id not br_new_*)", () => {
    renderWithFields(
      <BranchItemRow
        branch={existingBranch}
        activeSeedsForRelation={[]}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />
    )
    // Buttons in row order: drag-handle, collapsible-trigger, remove.
    fireEvent.click(screen.getAllByRole("button")[1])
    const aliasInput = screen.getByDisplayValue("title") as HTMLInputElement
    const typeInput = screen.getByDisplayValue("text") as HTMLInputElement
    expect(aliasInput.readOnly).toBe(true)
    expect(typeInput.readOnly).toBe(true)
  })

  it("alias input is editable for a new branch (id starting with br_new_)", () => {
    renderWithFields(
      <BranchItemRow
        branch={newBranch}
        activeSeedsForRelation={[]}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />
    )
    // Buttons in row order: drag-handle, collapsible-trigger, remove.
    fireEvent.click(screen.getAllByRole("button")[1])
    const aliasInput = screen.getByPlaceholderText("field_name") as HTMLInputElement
    expect(aliasInput.readOnly).toBe(false)
  })
})

describe("registry", () => {
  it("getEditComponent('repeater') resolves to FieldEditRepeater", () => {
    expect(getEditComponent("repeater" as never)).toBe(FieldEditRepeater)
  })

  it("getDisplayComponent('repeater') resolves to RepeaterDisplay", () => {
    expect(getDisplayComponent("repeater" as never)).toBe(RepeaterDisplay)
  })
})

// ─── GenericItemRow (Sprint 10) ────────────────────────────────────────────────

describe("GenericItemRow", () => {
  const subBranches: Branch[] = [
    { id: "br_q", alias: "question", label: "Question", type: "text" } as Branch,
    { id: "br_done", alias: "done", label: "Done", type: "boolean" } as Branch,
  ]

  it("renders a field per sub-branch via the registry edit component", () => {
    renderWithFields(
      <GenericItemRow
        id="item-0"
        subBranches={subBranches}
        value={{ question: "Why?", done: false }}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />
    )
    expect(screen.getByDisplayValue("Why?")).toBeInTheDocument()
    expect(screen.getAllByText("Done").length).toBeGreaterThan(0)
  })

  it("calls onChange with the updated record when a sub-field changes", () => {
    const onChange = vi.fn()
    renderWithFields(
      <GenericItemRow
        id="item-0"
        subBranches={subBranches}
        value={{ question: "Why?", done: false }}
        onChange={onChange}
        onRemove={vi.fn()}
      />
    )
    fireEvent.change(screen.getByDisplayValue("Why?"), { target: { value: "Why not?" } })
    expect(onChange).toHaveBeenCalledWith({ question: "Why not?", done: false })
  })

  it("calls onRemove when the remove button is clicked", () => {
    const onRemove = vi.fn()
    renderWithFields(
      <GenericItemRow
        id="item-0"
        subBranches={subBranches}
        value={{ question: "Why?", done: false }}
        onChange={vi.fn()}
        onRemove={onRemove}
      />
    )
    fireEvent.click(screen.getByRole("button", { name: /remove item/i }))
    expect(onRemove).toHaveBeenCalled()
  })

  it("renders a file sub-field with the media editor and skips relation, repeater and group", () => {
    const mixed: Branch[] = [
      ...subBranches,
      { id: "br_rel", alias: "related", label: "Related", type: "relation", targetSeed: "tags" } as Branch,
      { id: "br_file", alias: "asset", label: "Asset", type: "file" } as Branch,
      { id: "br_nested", alias: "nested", label: "Nested", type: "repeater", fields: [] } as Branch,
      { id: "br_group", alias: "block", label: "Block", type: "group", fields: [] } as Branch,
    ]

    renderWithFields(
      <GenericItemRow id="item-0" subBranches={mixed} value={{ question: "Why?", done: false }} onChange={vi.fn()} onRemove={vi.fn()} />
    )

    expect(screen.getByText("Asset")).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/link/i)).toBeInTheDocument()
    expect(screen.queryByText("Related")).not.toBeInTheDocument()
    expect(screen.queryByText("Nested")).not.toBeInTheDocument()
    expect(screen.queryByText("Block")).not.toBeInTheDocument()
  })

  it("marks a requiredOnCreate sub-field with the required sign", () => {
    const required: Branch[] = [{ ...subBranches[0], requiredOnCreate: true }, subBranches[1]]

    renderWithFields(
      <GenericItemRow id="item-0" subBranches={required} value={{}} onChange={vi.fn()} onRemove={vi.fn()} />
    )

    expect(screen.getByText("Question").closest("label")!.querySelector("svg")).not.toBeNull()
    expect(screen.getAllByText("Done")[0].closest("label")!.querySelector("svg")).toBeNull()
  })
})

// ─── RepeaterDisplay (Sprint 10) ────────────────────────────────────────────────

describe("RepeaterDisplay", () => {
  const branch = { id: "br_items", alias: "items", label: "Items", type: "repeater" } as unknown as Branch

  it("shows a placeholder for an empty array", () => {
    renderWithFields(<RepeaterDisplay branch={branch} value={[]} />)
    expect(screen.getByText("-")).toBeInTheDocument()
  })

  it("shows a placeholder for a non-array value", () => {
    renderWithFields(<RepeaterDisplay branch={branch} value={null} />)
    expect(screen.getByText("-")).toBeInTheDocument()
  })

  it("shows the item count for a non-empty array", () => {
    renderWithFields(<RepeaterDisplay branch={branch} value={[{ question: "A" }, { question: "B" }]} />)
    expect(screen.getByText("2 items")).toBeInTheDocument()
  })

  it("uses singular form for a single item", () => {
    renderWithFields(<RepeaterDisplay branch={branch} value={[{ question: "A" }]} />)
    expect(screen.getByText("1 item")).toBeInTheDocument()
  })
})

// ─── FieldEditRepeater: 'fields' item kind (Sprint 10) ──────────────────────────

describe("FieldEditRepeater (itemKind: fields)", () => {
  const repeaterBranch = {
    id: "br_items",
    alias: "items",
    label: "Items",
    type: "repeater",
    fields: [
      { id: "br_q", alias: "question", label: "Question", type: "text" },
      { id: "br_a", alias: "answer", label: "Answer", type: "text" },
    ],
  } as unknown as Branch

  it("renders a GenericItemRow per item", () => {
    renderWithFields(
      <FieldEditRepeater
        branch={repeaterBranch}
        value={[{ question: "Q1", answer: "A1" }, { question: "Q2", answer: "A2" }]}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByDisplayValue("Q1")).toBeInTheDocument()
    expect(screen.getByDisplayValue("Q2")).toBeInTheDocument()
  })

  it("add seeds a blank record from branch.fields", () => {
    const onChange = vi.fn()
    renderWithFields(<FieldEditRepeater branch={repeaterBranch} value={[]} onChange={onChange} />)
    fireEvent.click(screen.getByRole("button", { name: /add item/i }))
    expect(onChange).toHaveBeenCalledWith([{ _id: expect.any(String), question: "", answer: "" }])
  })

  it("keeps a row's _id through an edit and a move", () => {
    const changes = vi.fn()
    function Harness() {
      const [value, setValue] = useState<unknown>([{ _id: "anna", question: "Anna" }, { _id: "marco", question: "Marco" }])
      return <FieldEditRepeater branch={repeaterBranch} value={value} onChange={(next) => { setValue(next); changes(next) }} />
    }
    renderWithFields(<Harness />)
    fireEvent.change(screen.getByDisplayValue("Marco"), { target: { value: "Marco R." } })

    act(() => dnd.onDragEnd?.({ active: { id: "marco" }, over: { id: "anna" } } as DragEndEvent))

    expect(changes).toHaveBeenLastCalledWith([{ _id: "marco", question: "Marco R." }, { _id: "anna", question: "Anna" }])
  })
})

// ─── FieldEditRepeater: cardinality bounds (Sprint 11) ──────────────────────────

describe("FieldEditRepeater cardinality bounds", () => {
  const boundedBranch = {
    id: "br_items",
    alias: "items",
    label: "Items",
    type: "repeater",
    fields: [
      { id: "br_q", alias: "question", label: "Question", type: "text" },
    ],
  } as unknown as Branch

  it("hides Add when maxItems: 1 and one item is present", () => {
    renderWithFields(
      <FieldEditRepeater
        branch={{ ...boundedBranch, maxItems: 1 }}
        value={[{ question: "Q1" }]}
        onChange={vi.fn()}
      />
    )
    expect(screen.queryByRole("button", { name: /add item/i })).not.toBeInTheDocument()
  })

  it("disables remove when minItems: 1 and one item is present", () => {
    renderWithFields(
      <FieldEditRepeater
        branch={{ ...boundedBranch, minItems: 1 }}
        value={[{ question: "Q1" }]}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByRole("button", { name: /remove item/i })).toBeDisabled()
  })

  it("allows add/remove when no bounds are set", () => {
    renderWithFields(
      <FieldEditRepeater
        branch={boundedBranch}
        value={[{ question: "Q1" }]}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByRole("button", { name: /add item/i })).toBeEnabled()
    expect(screen.getByRole("button", { name: /remove item/i })).toBeEnabled()
  })
})

// ─── BranchItemRow: repeater sub-fields (Sprint 10 — Sprint 06 interaction) ────

describe("BranchItemRow as a repeater sub-field (subField=true)", () => {
  const subFieldBranch = { id: "br_q", alias: "question", label: "Question", type: "text" } as Branch

  it("alias and type inputs are editable even though the id is not br_new_*", () => {
    renderWithFields(
      <BranchItemRow
        branch={subFieldBranch}
        activeSeedsForRelation={[]}
        subField
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />
    )
    fireEvent.click(screen.getAllByRole("button")[1])
    const aliasInput = screen.getByDisplayValue("question") as HTMLInputElement
    expect(aliasInput.readOnly).toBe(false)
  })

  it("offers file among the sub-field types and not relation, repeater or group", () => {
    renderWithFields(
      <BranchItemRow
        branch={{ ...subFieldBranch, id: "br_new_1" }}
        activeSeedsForRelation={[]}
        subField
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />
    )

    fireEvent.click(screen.getAllByRole("button")[1])
    fireEvent.click(screen.getAllByRole("combobox")[0])

    expect(screen.getByText("File / Media")).toBeInTheDocument()
    expect(screen.queryByText("Relation")).not.toBeInTheDocument()
    expect(screen.queryByText("Repeater")).not.toBeInTheDocument()
    expect(screen.queryByText("Group")).not.toBeInTheDocument()
  })

  it("does not show the Policies section", () => {
    renderWithFields(
      <BranchItemRow
        branch={subFieldBranch}
        activeSeedsForRelation={[]}
        subField
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />
    )
    fireEvent.click(screen.getAllByRole("button")[1])
    expect(screen.queryByText("Policies")).not.toBeInTheDocument()
  })
})

// ─── BranchItemRow: 'repeater' top-level branch type (Seed Builder, Sprint 10) ─

describe("BranchItemRow with branch.type === 'repeater'", () => {
  const repeaterBranch = {
    id: "br_items", alias: "items", label: "Items", type: "repeater", fields: [],
  } as unknown as Branch

  it("renders a nested sub-field editor with an 'add field' button", () => {
    renderWithFields(
      <BranchItemRow
        branch={repeaterBranch}
        activeSeedsForRelation={[]}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />
    )
    fireEvent.click(screen.getAllByRole("button")[1])
    expect(screen.getByRole("button", { name: /add field/i })).toBeInTheDocument()
  })

  it("adding a sub-field updates branch.fields via onChange", () => {
    const onChange = vi.fn()
    renderWithFields(
      <BranchItemRow
        branch={repeaterBranch}
        activeSeedsForRelation={[]}
        onChange={onChange}
        onRemove={vi.fn()}
      />
    )
    fireEvent.click(screen.getAllByRole("button")[1])
    fireEvent.click(screen.getByRole("button", { name: /add field/i }))
    expect(onChange).toHaveBeenCalledTimes(1)
    const updated = onChange.mock.calls[0][0] as Branch
    expect(updated.fields).toHaveLength(1)
    expect(updated.fields?.[0].id).toMatch(/^br_new_/)
  })

  it("editing minItems updates the branch via onChange (Sprint 11)", () => {
    const onChange = vi.fn()
    renderWithFields(
      <BranchItemRow
        branch={repeaterBranch}
        activeSeedsForRelation={[]}
        onChange={onChange}
        onRemove={vi.fn()}
      />
    )
    fireEvent.click(screen.getAllByRole("button")[1])

    const [minItemsInput] = screen.getAllByRole("spinbutton") as HTMLInputElement[]
    fireEvent.change(minItemsInput, { target: { value: "1" } })
    expect(onChange).toHaveBeenLastCalledWith({ ...repeaterBranch, minItems: 1 })
  })

  it("editing maxItems updates the branch via onChange (Sprint 11)", () => {
    const onChange = vi.fn()
    renderWithFields(
      <BranchItemRow
        branch={{ ...repeaterBranch, minItems: 1 }}
        activeSeedsForRelation={[]}
        onChange={onChange}
        onRemove={vi.fn()}
      />
    )
    fireEvent.click(screen.getAllByRole("button")[1])

    const [, maxItemsInput] = screen.getAllByRole("spinbutton") as HTMLInputElement[]
    fireEvent.change(maxItemsInput, { target: { value: "5" } })
    expect(onChange).toHaveBeenLastCalledWith({ ...repeaterBranch, minItems: 1, maxItems: 5 })
  })

  it("clearing maxItems falls back to undefined (Sprint 11)", () => {
    const onChange = vi.fn()
    renderWithFields(
      <BranchItemRow
        branch={{ ...repeaterBranch, maxItems: 5 }}
        activeSeedsForRelation={[]}
        onChange={onChange}
        onRemove={vi.fn()}
      />
    )
    fireEvent.click(screen.getAllByRole("button")[1])

    const [, maxItemsInput] = screen.getAllByRole("spinbutton") as HTMLInputElement[]
    fireEvent.change(maxItemsInput, { target: { value: "" } })
    expect(onChange).toHaveBeenLastCalledWith({ ...repeaterBranch, maxItems: undefined })
  })
})

// ─── group branch + repeater content errors ───────────────────────────────────

describe("BranchItemRow with branch.type === 'group'", () => {
  const groupBranch = { id: "br_new_g", alias: "cover", label: "Cover", type: "group", fields: [] } as unknown as Branch

  function renderRow(branch: Branch, onChange = vi.fn()) {
    renderWithFields(<BranchItemRow branch={branch} activeSeedsForRelation={[]} onChange={onChange} onRemove={vi.fn()} />)
    fireEvent.click(screen.getAllByRole("button")[1])
    return onChange
  }

  it("offers group among the top-level types of a new branch", () => {
    renderRow({ ...groupBranch, type: "text" } as Branch)

    fireEvent.click(screen.getAllByRole("combobox")[0])

    expect(screen.getByText("Group")).toBeInTheDocument()
  })

  it("shows the sub-field editor without the min and max inputs", () => {
    renderRow(groupBranch)

    expect(screen.getByText("Group fields")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /add field/i })).toBeInTheDocument()
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument()
  })

  it("switching a new branch from repeater to group keeps fields and drops minItems and maxItems", () => {
    const sub = { id: "br_new_s", alias: "alt", label: "Alt", type: "text" } as Branch
    const repeater = { ...groupBranch, type: "repeater", fields: [sub], minItems: 1, maxItems: 4 } as Branch
    const onChange = renderRow(repeater)

    fireEvent.click(screen.getAllByRole("combobox")[0])
    fireEvent.click(screen.getByRole("option", { name: "Group" }))

    const updated = onChange.mock.calls[0][0] as Branch
    expect(updated.type).toBe("group")
    expect(updated.fields).toEqual([sub])
    expect(updated).not.toHaveProperty("minItems")
    expect(updated).not.toHaveProperty("maxItems")
  })

  it("switching a new branch from group to text drops fields", () => {
    const sub = { id: "br_new_s", alias: "alt", label: "Alt", type: "text" } as Branch
    const onChange = renderRow({ ...groupBranch, fields: [sub] } as Branch)

    fireEvent.click(screen.getAllByRole("combobox")[0])
    fireEvent.click(screen.getByRole("option", { name: "Text" }))

    const updated = onChange.mock.calls[0][0] as Branch
    expect(updated.type).toBe("text")
    expect(updated).not.toHaveProperty("fields")
  })
})

describe("FieldEditRepeater content errors", () => {
  const gallery = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!.branches.find((branch) => branch.alias === "gallery")!

  it("keeps the Alt text typed in a row while its image is still uploading", async () => {
    let finishUpload!: (url: string) => void
    vi.mocked(uploadFile).mockReturnValue(new Promise<string>((resolve) => { finishUpload = resolve }))
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState<unknown>([{}])
      return <FieldEditRepeater branch={gallery} value={value} onChange={(next) => { setValue(next); onChange(next) }} />
    }
    renderWithFields(<Harness />)
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "tree.png", { type: "image/png" })] } })
    fireEvent.change(screen.getByText("Alt text").closest<HTMLElement>("div.space-y-2")!.querySelector("input")!, { target: { value: "A tree" } })

    finishUpload("/api/media/abc.png")

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith([{ alt: "A tree", image: "/api/media/abc.png" }]))
  })

  it("shows the [1].image error only in the second row", () => {
    renderWithFields(
      <FieldEditRepeater branch={gallery} value={[{ image: "a" }, { image: "b" }]} onChange={vi.fn()} errors={{ "[1].image": "Image is required" }} />
    )

    const rows = screen.getAllByText("Image").map((label) => label.closest<HTMLElement>("div.rounded-lg")!)
    expect(rows[0]).not.toHaveTextContent("Image is required")
    expect(rows[1]).toHaveTextContent("Image is required")
  })
})

describe("FieldEditRepeater (upload while rows change)", () => {
  const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
  const gallery = posts.branches.find((branch) => branch.alias === "gallery")!
  const UPLOADED_URL = "/api/media/new.png"

  /** Renders two rows, starts an upload in the second one and returns the handles to finish it. */
  function startUploadInSecondRow() {
    let finishUpload!: (url: string) => void
    vi.mocked(uploadFile).mockReturnValue(new Promise<string>((resolve) => { finishUpload = resolve }))
    const changes = vi.fn()
    function Harness() {
      const [value, setValue] = useState<unknown>([{ caption: "A" }, { caption: "B" }])
      return <FieldEditRepeater branch={gallery} value={value} onChange={(next) => { setValue(next); changes(next) }} />
    }
    renderWithFields(<Harness />)
    fireEvent.change(document.querySelectorAll('input[type="file"]')[1]!, { target: { files: [new File(["x"], "tree.png", { type: "image/png" })] } })
    return { changes, finishUpload }
  }

  it("writes the uploaded file to its own row after an earlier row is removed", async () => {
    const { changes, finishUpload } = startUploadInSecondRow()

    fireEvent.click(screen.getAllByRole("button", { name: /remove item/i })[0]!)
    await act(async () => { finishUpload(UPLOADED_URL) })

    expect(changes).toHaveBeenLastCalledWith([expect.objectContaining({ caption: "B" })])
    expect(Object.values(changes.mock.lastCall![0][0])).toContain(UPLOADED_URL)
  })

  it("discards the uploaded file when its row is removed", async () => {
    const { changes, finishUpload } = startUploadInSecondRow()

    fireEvent.click(screen.getAllByRole("button", { name: /remove item/i })[1]!)
    await act(async () => { finishUpload(UPLOADED_URL) })

    expect(changes).toHaveBeenLastCalledWith([{ caption: "A" }])
  })
})

describe("BranchItemRow of a repeater with a sub-field", () => {
  const alt: Branch = { id: "br_13b", alias: "alt", label: "Alt text", type: "text" }

  function renderOpenRows(sub: Branch) {
    const onChange = vi.fn()
    function Harness() {
      const [branch, setBranch] = useState<Branch>({
        id: "br_13", alias: "gallery", label: "Gallery", type: "repeater", fields: [sub],
      })
      return (
        <BranchItemRow
          branch={branch}
          activeSeedsForRelation={[]}
          onChange={(next) => { setBranch(next); onChange(next) }}
          onRemove={vi.fn()}
        />
      )
    }
    renderWithFields(<Harness />)
    fireEvent.click(screen.getAllByRole("button")[1])
    const subRowHeader = screen.getByText(sub.alias, { selector: "span" }).closest<HTMLElement>("div.p-3")!
    fireEvent.click(within(subRowHeader).getAllByRole("button")[1])
    return onChange
  }

  it("emits localized inside branch.fields when Localized is toggled on a sub-field", () => {
    const onChange = renderOpenRows(alt)

    fireEvent.click(screen.getByRole("switch", { name: "Localized" }))

    expect((onChange.mock.lastCall![0] as Branch).fields).toEqual([{ ...alt, localized: true }])
  })

  it("removes localized when the type of a localized sub-field changes to number", () => {
    const onChange = renderOpenRows({ ...alt, id: "br_new_1", localized: true })
    fireEvent.click(screen.getAllByRole("combobox").at(-1)!)

    fireEvent.click(screen.getByRole("option", { name: "Number" }))

    expect((onChange.mock.lastCall![0] as Branch).fields).toEqual([{ ...alt, id: "br_new_1", type: "number" }])
  })
})
