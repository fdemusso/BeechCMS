// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Selection shortcuts, driven through a rendered DataTable: which rows end up selected is what a
 * bulk edit or delete touches. The delayed plain click and double click are in
 * data-table-row-click.test.tsx.
 */

import * as React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ColumnDef, RowSelectionState } from "@tanstack/react-table"

import { DataTable } from "@/components/ui/data-table"

type Row = { id: string; name: string }

const columns: ColumnDef<Row, string>[] = [
  { accessorKey: "name", header: "Name" },
  {
    id: "extra",
    header: "Extra",
    cell: ({ row }) => (
      <>
        <a href="#row">link {row.index + 1}</a>
        <input aria-label={`note ${row.index + 1}`} />
      </>
    ),
  },
]

// Ids start with a letter: happy-dom cannot match the escaped form of a leading digit.
// The helpers below speak in row numbers.
const data: Row[] = ["1", "2", "3", "4", "5"].map((n) => ({ id: `r${n}`, name: `row ${n}` }))

interface HarnessProps {
  initial?: string[]
  pageSize?: number
  onDeleteRows?: (rowIds: string[]) => void
  onActivate?: (row: Row) => void
}

function Harness({ initial = [], pageSize, onDeleteRows, onActivate }: HarnessProps) {
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>(() =>
    Object.fromEntries(initial.map((n) => [`r${n}`, true]))
  )
  return (
    <>
      <DataTable
        columns={columns}
        data={data}
        pageSize={pageSize}
        getRowId={(row) => row.id}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
        onDeleteRows={onDeleteRows}
        onRowDoubleClick={onActivate}
        renderRowContextMenuContent={(row) => <div>menu of {row.name}</div>}
      />
      <output data-testid="selection">{Object.keys(rowSelection).filter((id) => rowSelection[id]).map((id) => id.slice(1)).sort().join(",")}</output>
    </>
  )
}

/** One row per page, as a server-paginated list hands them to the table. */
function ServerPaged({ onDeleteRows }: { onDeleteRows: (rowIds: string[]) => void }) {
  const [pageIndex, setPageIndex] = React.useState(0)
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({})
  return (
    <>
      <button type="button" onClick={() => setPageIndex(1)}>next page</button>
      <DataTable
        columns={columns}
        data={[data[pageIndex]]}
        manualPagination
        pageCount={data.length}
        pageIndex={pageIndex}
        getRowId={(row) => row.id}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
        onDeleteRows={onDeleteRows}
      />
    </>
  )
}

const selected = () => screen.getByTestId("selection").textContent
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-row-id="r${id}"]`)!
const focused = () => document.querySelector("[data-focused]")?.getAttribute("data-row-id")?.slice(1) ?? null
const root = () => document.querySelector<HTMLElement>("[data-datatable-root]")!
const press = (key: string, modifiers: Partial<KeyboardEventInit> = {}) => fireEvent.keyDown(root(), { key, ...modifiers })
const clickRow = (id: string, modifiers: Partial<MouseEventInit> = {}) => fireEvent.click(screen.getByText(`row ${id}`), modifiers)

describe("useDataTableSelection", () => {
  beforeEach(() => vi.clearAllMocks())

  describe("modifier clicks", () => {
    it("Ctrl+click adds a row and a second Ctrl+click removes it", () => {
      render(<Harness initial={["1"]} />)
      clickRow("3", { ctrlKey: true })
      const afterFirst = selected()

      clickRow("3", { metaKey: true })

      expect(afterFirst).toBe("1,3")
      expect(selected()).toBe("1")
    })

    it("Shift+click replaces the selection with the range from the anchor row", () => {
      render(<Harness initial={["5"]} />)
      clickRow("2", { ctrlKey: true })

      clickRow("4", { shiftKey: true })

      expect(selected()).toBe("2,3,4")
    })

    it("Ctrl+Shift+click adds the range and keeps the rows selected before", () => {
      render(<Harness initial={["5"]} />)
      clickRow("1", { ctrlKey: true })

      clickRow("2", { shiftKey: true, ctrlKey: true })

      expect(selected()).toBe("1,2,5")
    })

    it("Shift+click on the only selected row clears the selection", () => {
      render(<Harness />)
      clickRow("2", { ctrlKey: true })

      clickRow("2", { shiftKey: true })

      expect(selected()).toBe("")
    })

    it("a modifier click on a link leaves the selection to the browser", () => {
      render(<Harness initial={["1"]} />)

      fireEvent.click(screen.getByText("link 3"), { ctrlKey: true })

      expect(selected()).toBe("1")
    })
  })

  describe("keyboard", () => {
    it.each([
      ["ArrowDown from no focused row selects the first row", [["ArrowDown"]], "1"],
      ["ArrowUp from no focused row selects the last row", [["ArrowUp"]], "5"],
      ["the arrows move the single selection", [["ArrowDown"], ["ArrowDown"], ["ArrowDown"], ["ArrowUp"]], "2"],
      ["ArrowDown stops on the last row", [["End"], ["ArrowDown"]], "5"],
      ["Home selects the first row", [["End"], ["Home"]], "1"],
      ["Shift+ArrowDown extends the range", [["ArrowDown"], ["ArrowDown", { shiftKey: true }], ["ArrowDown", { shiftKey: true }]], "1,2,3"],
      ["Shift+ArrowUp shrinks the range back towards the anchor", [["ArrowDown"], ["ArrowDown", { shiftKey: true }], ["ArrowDown", { shiftKey: true }], ["ArrowUp", { shiftKey: true }]], "1,2"],
      ["Ctrl+Arrow moves the focus and leaves the selection", [["ArrowDown"], ["ArrowDown", { ctrlKey: true }]], "1"],
      ["Ctrl+Space adds the focused row", [["ArrowDown"], ["ArrowDown", { ctrlKey: true }], [" ", { ctrlKey: true }]], "1,2"],
      ["Ctrl+Space removes a focused row already selected", [["ArrowDown"], [" ", { ctrlKey: true }]], ""],
      ["Ctrl+Shift+ArrowDown extends to the last row", [["ArrowDown"], ["ArrowDown"], ["ArrowDown", { ctrlKey: true, shiftKey: true }]], "2,3,4,5"],
      ["Ctrl+Shift+ArrowUp extends to the first row", [["End"], ["ArrowUp"], ["ArrowUp", { ctrlKey: true, shiftKey: true }]], "1,2,3,4"],
      ["Ctrl+A selects every row", [["a", { ctrlKey: true }]], "1,2,3,4,5"],
      ["Ctrl+Shift+A clears the selection", [["a", { ctrlKey: true }], ["A", { ctrlKey: true, shiftKey: true }]], ""],
      ["Ctrl+I inverts the selection", [["ArrowDown"], ["i", { ctrlKey: true }]], "2,3,4,5"],
      ["Escape clears the selection", [["a", { ctrlKey: true }], ["Escape"]], ""],
      ["letters without a modifier change nothing", [["ArrowDown"], ["a"], ["i"], [" "]], "1"],
    ] satisfies [string, [string, Partial<KeyboardEventInit>?][], string][])("%s", (_name, keys, expected) => {
      render(<Harness />)

      for (const [key, modifiers] of keys) press(key, modifiers)

      expect(selected()).toBe(expected)
    })

    it("PageDown and PageUp move by the rows that fit in the table", () => {
      render(<Harness />)
      // happy-dom has no layout. Four rows of 48px fit: a page is three, one stays in view.
      Object.defineProperty(root(), "clientHeight", { value: 4 * 48 })
      press("PageDown")
      press("PageDown")
      const afterDown = selected()

      press("PageUp")

      expect(afterDown).toBe("5")
      expect(selected()).toBe("2")
    })

    it("the first Escape keeps the focused row and the second one drops it", () => {
      render(<Harness />)
      press("ArrowDown")
      press("Escape")
      const afterFirst = focused()

      press("Escape")

      expect(afterFirst).toBe("1")
      expect(focused()).toBeNull()
    })

    it("keys typed in a field of a row do not change the selection", () => {
      render(<Harness initial={["2"]} />)

      fireEvent.keyDown(screen.getByLabelText("note 1"), { key: "a", ctrlKey: true })

      expect(selected()).toBe("2")
    })

    it("Alt+ArrowRight changes page and Ctrl+A then adds that page to the selection", () => {
      render(<Harness initial={["1"]} pageSize={2} />)
      press("ArrowRight", { altKey: true })

      press("a", { ctrlKey: true })

      expect(selected()).toBe("1,3,4")
    })

    it("Alt+ArrowLeft goes back to the previous page", () => {
      render(<Harness pageSize={2} />)
      press("ArrowRight", { altKey: true })

      press("ArrowLeft", { altKey: true })

      expect(rowOf("1")).not.toBeNull()
    })

    it.each(["Delete", "Backspace"])("%s hands exactly the selected rows to the delete action", (key) => {
      const onDeleteRows = vi.fn()
      render(<Harness initial={["2", "4"]} onDeleteRows={onDeleteRows} />)

      press(key)

      expect(onDeleteRows.mock.calls).toEqual([[["r2", "r4"]]])
    })

    // Server pagination: the table only holds the rows of the page on screen.
    it("Delete includes the rows selected on the pages that are not loaded", () => {
      const onDeleteRows = vi.fn()
      render(<ServerPaged onDeleteRows={onDeleteRows} />)
      clickRow("1", { ctrlKey: true })
      fireEvent.click(screen.getByText("next page"))
      clickRow("2", { ctrlKey: true })

      press("Delete")

      expect(onDeleteRows.mock.calls).toEqual([[["r1", "r2"]]])
    })

    it.each([
      ["with nothing selected", [], {}],
      ["with Ctrl held", ["2"], { ctrlKey: true }],
    ])("Delete %s asks to delete nothing", (_name, initial, modifiers) => {
      const onDeleteRows = vi.fn()
      render(<Harness initial={initial} onDeleteRows={onDeleteRows} />)

      press("Delete", modifiers)

      expect(onDeleteRows).not.toHaveBeenCalled()
    })

    it("Enter opens the row when exactly one is selected", () => {
      const onActivate = vi.fn()
      render(<Harness initial={["3"]} onActivate={onActivate} />)

      press("Enter")

      expect(onActivate.mock.calls).toEqual([[data[2]]])
    })

    it("Enter opens nothing when several rows are selected", () => {
      const onActivate = vi.fn()
      render(<Harness initial={["1", "3"]} onActivate={onActivate} />)

      press("Enter")

      expect(onActivate).not.toHaveBeenCalled()
    })

    it.each([
      ["Shift+F10", "F10", { shiftKey: true }],
      ["the ContextMenu key", "ContextMenu", {}],
    ])("%s opens the context menu of the focused row", async (_name, key, modifiers) => {
      render(<Harness />)
      press("ArrowDown")

      press(key, modifiers)

      await waitFor(() => expect(screen.getByText("menu of row 1")).toBeInTheDocument())
    })
  })
})
