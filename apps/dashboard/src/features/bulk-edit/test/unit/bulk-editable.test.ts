// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Branch } from "@beechcms/core"
import { isBulkEditable } from "@/features/bulk-edit/bulk-editable"

const text: Branch = { id: "br_01", alias: "name", label: "Name", type: "text" }

describe("isBulkEditable", () => {
  it("accepts a plain visible field", () => {
    const isEditable = isBulkEditable(text)

    expect(isEditable).toBe(true)
  })

  it.each<[string, Branch]>([
    ["a hidden field", { ...text, policies: { visibility: "hidden" } }],
    ["an encrypted field", { ...text, policies: { privacy: "encrypt", visibility: "full" } }],
    ["a localized field", { ...text, localized: true }],
  ])("refuses %s", (_case, branch) => {
    const isEditable = isBulkEditable(branch)

    expect(isEditable).toBe(false)
  })
})
