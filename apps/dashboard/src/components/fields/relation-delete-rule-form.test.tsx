// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import type { Branch } from "@beechcms/core"
import { TooltipProvider } from "@/components/ui/tooltip"
import { BranchEditorForm } from "./edit/repeater/repeater-branch-item"

const relation: Branch = { id: "br_new_1", alias: "customer", label: "Customer", type: "relation", targetSeed: "customers" }

function renderForm(branch: Branch) {
  const onChange = vi.fn()
  render(
    <TooltipProvider>
      <BranchEditorForm branch={branch} activeSeedsForRelation={[]} onChange={onChange} />
    </TooltipProvider>,
  )
  return onChange
}

describe("delete rule of a relation in the field form", () => {
  it.each([
    { name: "an optional relation", overrides: {}, rule: /set null/i },
    { name: "a required relation", overrides: { requiredOnCreate: true, requiredOnUpdate: true }, rule: /restrict/i },
    { name: "a multiple relation", overrides: { multiple: true }, rule: /cascade/i },
  ])("shows the rule in force for $name that declares none", ({ overrides, rule }) => {
    renderForm({ ...relation, ...overrides })

    expect(screen.getByLabelText("On delete")).toHaveTextContent(rule)
  })

  it("drops an explicit SET NULL when the relation becomes required", () => {
    const onChange = renderForm({ ...relation, onDelete: "SET NULL" })

    fireEvent.click(screen.getByLabelText("Required"))

    expect(onChange).toHaveBeenCalledWith({ ...relation, requiredOnCreate: true, requiredOnUpdate: true })
  })
})
