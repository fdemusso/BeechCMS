// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { defineSeed, type WidgetFilter } from "@beechcms/core"

const mocked = vi.hoisted(() => ({ seeds: vi.fn() }))

vi.mock("@/features/shared", () => ({ useSchema: () => ({ data: mocked.seeds() }) }))

import { FiltersEditor } from "@/features/dashboard/builder/filters-editor"

// Rule 3.5 exception: the editor needs two comparable numbers, a date and a lone boolean.
const stock = defineSeed({
  slug: "stock",
  label: "Stock",
  labelPlural: "Stock",
  displayNameAlias: "name",
  branches: [
    { id: "br_01", alias: "name", label: "Name", type: "text" },
    { id: "br_02", alias: "quantity", label: "Quantity", type: "number" },
    { id: "br_03", alias: "minimum", label: "Minimum", type: "number" },
    { id: "br_04", alias: "active", label: "Active", type: "boolean" },
    { id: "br_05", alias: "expires_on", label: "Expires on", type: "date", format: "date" },
  ],
})

const changed = vi.fn()

function Editor({ initial }: { initial?: WidgetFilter[] }) {
  const [filters, setFilters] = useState(initial)
  return (
    <FiltersEditor
      seedSlug="stock"
      value={filters}
      onChange={(next) => {
        changed(next)
        setFilters(next)
      }}
    />
  )
}

async function pick(label: string, option: string) {
  await userEvent.click(screen.getByRole("combobox", { name: label }))
  await userEvent.click(await screen.findByRole("option", { name: option }))
}

async function optionsOf(label: string): Promise<string[]> {
  await userEvent.click(screen.getByRole("combobox", { name: label }))
  const listbox = await screen.findByRole("listbox")
  const names = within(listbox).getAllByRole("option").map((option) => option.textContent ?? "")
  await userEvent.keyboard("{Escape}")
  return names
}

describe("FiltersEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.seeds.mockReturnValue([stock])
  })

  it("names the statuses instead of showing their stored value", async () => {
    render(<Editor initial={[{ column: "status", op: "eq", compare: { kind: "value", value: "published" } }]} />)

    await userEvent.click(screen.getByRole("button", { name: "Value" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: "Draft" }))

    expect(changed).toHaveBeenLastCalledWith([{ column: "status", op: "eq", compare: { kind: "value", value: "draft" } }])
  })

  it("adds a filter on the first field with its first condition and no operand", async () => {
    render(<Editor />)

    await userEvent.click(screen.getByRole("button", { name: "Add filter" }))

    expect(changed).toHaveBeenLastCalledWith([{ column: "name", op: "eq" }])
  })

  it("keeps the operand only when the new field is of the same kind", async () => {
    render(<Editor initial={[{ column: "quantity", op: "lt", compare: { kind: "value", value: 5 } }]} />)

    await pick("Field", "Minimum")
    await pick("Field", "Active")

    expect(changed.mock.calls).toEqual([
      [[{ column: "minimum", op: "lt", compare: { kind: "value", value: 5 } }]],
      [[{ column: "active", op: "eq" }]],
    ])
  })

  it("offers only the comparable fields when comparing with another field", async () => {
    render(<Editor initial={[{ column: "quantity", op: "lt" }]} />)

    await pick("Compare with", "Another field")

    expect(await optionsOf("Compared field")).toEqual(["Minimum"])
    expect(changed).toHaveBeenLastCalledWith([{ column: "quantity", op: "lt", compare: { kind: "field", column: "" } }])
  })

  it("writes a day relative to today from the direction and the number of days", async () => {
    render(<Editor initial={[{ column: "expires_on", op: "lte" }]} />)

    await pick("Compare with", "Day relative to today")
    await pick("Day", "After today")
    await userEvent.type(screen.getByRole("spinbutton", { name: "Number of days" }), "7")

    expect(changed).toHaveBeenLastCalledWith([
      { column: "expires_on", op: "lte", compare: { kind: "date", expression: "{{today+7}}" } },
    ])
  })

  it("asks nothing to compare with for a condition on emptiness", async () => {
    render(<Editor initial={[{ column: "quantity", op: "lt", compare: { kind: "value", value: 5 } }]} />)

    await pick("Condition", "Is empty")

    expect(changed).toHaveBeenLastCalledWith([{ column: "quantity", op: "is_empty" }])
    expect(screen.queryByRole("combobox", { name: "Compare with" })).not.toBeInTheDocument()
  })

  it("does not ask what to compare with when a boolean field is the only one of its kind", () => {
    render(<Editor initial={[{ column: "active", op: "eq" }]} />)

    expect(screen.queryByRole("combobox", { name: "Compare with" })).not.toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "Value" })).toBeInTheDocument()
  })

  it("leaves no filter list behind when the last filter is removed", async () => {
    render(<Editor initial={[{ column: "name", op: "eq" }]} />)

    await userEvent.click(screen.getByRole("button", { name: "Remove filter" }))

    expect(changed).toHaveBeenLastCalledWith(undefined)
  })

  it("stops offering filters at the tenth", () => {
    render(<Editor initial={Array.from({ length: 10 }, () => ({ column: "name", op: "is_empty" as const }))} />)

    expect(screen.getByRole("button", { name: "Add filter" })).toBeDisabled()
  })
})
