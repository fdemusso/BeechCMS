// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { defineSeed } from "@beechcms/core"
import { tableColumnAliases, toContentEntry } from "@/features/dashboard/lib/table-widget-rows"

// Rule 3.5 exception: the cases need more than four readable fields and a hidden one.
const seed = defineSeed({
  slug: "trees",
  label: "Tree",
  labelPlural: "Trees",
  displayNameAlias: "name",
  branches: [
    { id: "br_01", alias: "name", label: "Name", type: "text" },
    { id: "br_02", alias: "secret", label: "Secret", type: "text", policies: { visibility: "hidden" } },
    { id: "br_03", alias: "height", label: "Height", type: "number" },
    { id: "br_04", alias: "age", label: "Age", type: "number" },
    { id: "br_05", alias: "origin", label: "Origin", type: "text" },
    { id: "br_06", alias: "notes", label: "Notes", type: "text" },
  ],
})

describe("tableColumnAliases", () => {
  it.each([undefined, []])("shows the first four readable fields when the columns are %j", (configured) => {
    const aliases = tableColumnAliases(seed, configured)

    expect(aliases).toEqual(["name", "height", "age", "origin"])
  })

  it("keeps the configured order and leaves out hidden and unknown fields", () => {
    const aliases = tableColumnAliases(seed, ["notes", "secret", "removed", "name"])

    expect(aliases).toEqual(["notes", "name"])
  })
})

describe("toContentEntry", () => {
  it("separates the fields of the entry from its metadata", () => {
    const entry = toContentEntry({ id: "entry-1", slug: "oak", status: "published", createdAt: 1, updatedAt: 2, name: "Oak", height: 20 })

    expect(entry).toEqual({
      id: "entry-1",
      slug: "oak",
      status: "published",
      created_at: 1,
      updated_at: 2,
      data: { name: "Oak", height: 20 },
    })
  })
})
