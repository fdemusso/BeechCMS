// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect } from "vitest"
import type { Branch } from "@beechcms/core"
import { branchIssue, deriveAlias } from "@/features/seed-builder/lib/field-alias"

const posts = { slug: "posts" }

const field = (alias: string, extra: Partial<Branch> = {}): Branch => ({
  id: `br_new_${alias}`, alias, label: alias, type: "text", ...extra,
})

describe("deriveAlias", () => {
  it("turns a name into a snake_case alias", () => {
    expect(deriveAlias("Data di nascita", "text", [], posts)).toBe("data_di_nascita")
  })

  it("starts with a letter", () => {
    expect(deriveAlias("2nd address", "text", [], posts)).toBe("f_2nd_address")
  })

  it("never returns a reserved word", () => {
    expect(deriveAlias("Status", "text", [], posts)).toBe("status_2")
    expect(deriveAlias("ID", "text", [], posts)).toBe("id_2")
  })

  it("never returns an alias already in use", () => {
    expect(deriveAlias("Title", "text", [field("title")], posts)).toBe("title_2")
    expect(deriveAlias("Title", "text", [field("title"), field("title_2")], posts)).toBe("title_3")
  })

  it("ignores case when it looks for an alias already in use", () => {
    expect(deriveAlias("Main image", "text", [field("Main_Image")], posts)).toBe("main_image_2")
  })

  it("avoids a name the search index keeps for itself only when the field is a text", () => {
    expect(deriveAlias("Rank", "text", [], posts)).toBe("rank_2")
    expect(deriveAlias("Rank", "number", [], posts)).toBe("rank")
  })

  it("gives an empty alias for a name with nothing usable", () => {
    expect(deriveAlias("???", "text", [], posts)).toBe("")
  })
})

describe("branchIssue", () => {
  it("accepts a complete field", () => {
    const title = field("title")
    expect(branchIssue(title, [title], posts)).toBeNull()
  })

  it("names the first problem of an incomplete one", () => {
    expect(branchIssue(field(""), [], posts)).toBe("alias")
    expect(branchIssue(field("Bad Alias"), [], posts)).toBe("alias")
    expect(branchIssue(field("id"), [], posts)).toBe("reserved")
    const a = field("title")
    const b = { ...field("title"), id: "br_new_other" }
    expect(branchIssue(a, [a, b], posts)).toBe("duplicate")
    expect(branchIssue(field("owner", { type: "relation" }), [], posts)).toBe("target")
  })
})

describe("branchIssue for names the engine needs", () => {
  const email = field("email", { policies: { classification: "confidential", filter: true } })

  it.each([
    ["the drafts table has", field("live_snapshot_at", { type: "number" }), { slug: "posts", allowDrafts: true }],
    ["the blind index of another field has", field("email_bidx", { type: "number" }), posts],
    ["a system column has in another case", field("created_At"), posts],
  ])("returns reserved for a name %s", (_name, branch, context) => {
    const issue = branchIssue(branch, [email, branch], context)

    expect(issue).toBe("reserved")
  })

  it("accepts a drafts column name while drafts are off", () => {
    const snapshot = field("live_snapshot_at", { type: "number" })

    expect(branchIssue(snapshot, [snapshot], posts)).toBeNull()
  })

  it("returns duplicate for two aliases that differ only in case", () => {
    const price = field("price")

    expect(branchIssue(price, [price, field("Price")], posts)).toBe("duplicate")
  })
})

describe("branchIssue for composite fields", () => {
  it("returns subFields for a group without sub-fields", () => {
    const group = field("cover", { type: "group", fields: [] })

    expect(branchIssue(group, [group], posts)).toBe("subFields")
  })

  it.each([
    ["an empty alias", [field("")]],
    ["a duplicate alias", [field("alt"), { ...field("alt"), id: "br_new_other" }]],
  ])("returns subFields for a sub-field with %s in the same container", (_name, fields) => {
    const group = field("cover", { type: "group", fields })

    const issue = branchIssue(group, [group], posts)

    expect(issue).toBe("subFields")
  })

  it("returns null for a repeater without sub-fields", () => {
    const repeater = field("items", { type: "repeater", fields: [] })

    expect(branchIssue(repeater, [repeater], posts)).toBeNull()
  })
})
