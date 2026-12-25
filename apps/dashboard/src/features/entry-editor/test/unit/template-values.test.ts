// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Branch } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import type { DateExpressionBranch } from "@/components/fields"
import { pickTemplateValues, templateModeBranches } from "../../lib/template-values"

const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!

// The canonical posts seed has no date, confidential, restricted, boolean or localized field, so the suite adds one of each.
const branches: Branch[] = [
  ...posts.branches,
  { id: "br_20", alias: "publish_on", label: "Publish on", type: "date" },
  { id: "br_21", alias: "tax_code", label: "Tax code", type: "text", policies: { classification: "confidential" } },
  { id: "br_22", alias: "pin", label: "Pin", type: "text", policies: { classification: "restricted" } },
  { id: "br_23", alias: "featured", label: "Featured", type: "boolean" },
  { id: "br_24", alias: "subtitle", label: "Subtitle", type: "text", localized: true },
]

const aliasesOf = (list: readonly Branch[]) => list.map((branch) => branch.alias)

describe("templateModeBranches", () => {
  it("leaves out the restricted field whether or not confidential values are shown", () => {
    const shown = templateModeBranches(branches, true)

    expect(aliasesOf(shown)).not.toContain("pin")
  })

  it("keeps the confidential field when confidential values are shown", () => {
    const shown = templateModeBranches(branches, true)

    expect(aliasesOf(shown)).toContain("tax_code")
  })

  it("leaves out the confidential field when confidential values are not shown", () => {
    const hidden = templateModeBranches(branches, false)

    expect(aliasesOf(hidden)).not.toContain("tax_code")
  })

  it("marks no field required, so neither requiredOnCreate nor requiredOnUpdate survives", () => {
    const result = templateModeBranches(branches, true)

    expect(result.find((branch) => branch.alias === "title")).toMatchObject({
      requiredOnCreate: false,
      requiredOnUpdate: false,
    })
    expect(result.some((branch) => branch.requiredOnCreate || branch.requiredOnUpdate)).toBe(false)
    expect(branches.find((branch) => branch.alias === "title")?.requiredOnCreate).toBe(true)
  })

  it("flags date fields, and only date fields, to take a date expression", () => {
    const flagged = templateModeBranches(branches, true).filter(
      (branch) => (branch as DateExpressionBranch).acceptsDateExpression === true
    )

    expect(aliasesOf(flagged)).toEqual(["publish_on"])
  })
})

describe("pickTemplateValues", () => {
  it("keeps only the aliases the template sets and never sends slug or status", () => {
    const payload = { slug: "new-post", status: "published", title: "Digest", view_count: 3, contact_email: "a@b.c" }

    const values = pickTemplateValues(branches, payload, new Set(["title", "view_count"]))

    expect(values).toEqual({ title: "Digest", view_count: 3 })
  })

  it("drops values the editor produces for an empty field, so a cleared field leaves the template", () => {
    const emptyDoc = { type: "doc", content: [{ type: "paragraph" }] }
    const payload = { title: "", contact_email: null, tags: [], body: emptyDoc, author_id: "" }
    const setAliases = new Set(Object.keys(payload))

    const values = pickTemplateValues(branches, payload, setAliases)

    expect(values).toEqual({})
  })

  it("keeps false on a boolean the user set", () => {
    const values = pickTemplateValues(branches, { featured: false }, new Set(["featured"]))

    expect(values).toEqual({ featured: false })
  })

  it("keeps the filled locales of a localized value", () => {
    const payload = { subtitle: { it: "Settimanale", en: null }, title: "Digest" }

    const values = pickTemplateValues(branches, payload, new Set(["subtitle"]))

    expect(values).toEqual({ subtitle: { it: "Settimanale" } })
  })

  it("drops a localized field when every locale is blank", () => {
    const payload = { subtitle: { it: "", en: null } }

    const values = pickTemplateValues(branches, payload, new Set(["subtitle"]))

    expect(values).toEqual({})
  })
})

describe("group fields in a template", () => {
  const cover = posts.branches.find((branch) => branch.alias === "cover")!

  it("templateModeBranches marks no sub-field of cover required", () => {
    const result = templateModeBranches(branches, true)

    const subFields = result.find((branch) => branch.alias === "cover")!.fields!
    expect(subFields.map((sub) => [sub.requiredOnCreate, sub.requiredOnUpdate])).toEqual([[false, false], [false, false], [false, false]])
  })

  it("templateModeBranches does not flag a date sub-field of a group as a date expression", () => {
    const withDate: Branch = { ...cover, fields: [...(cover.fields ?? []), { id: "br_30", alias: "taken_on", label: "Taken on", type: "date" }] }

    const result = templateModeBranches([withDate], true)

    expect((result[0].fields!.at(-1) as DateExpressionBranch).acceptsDateExpression).toBeUndefined()
  })

  it("pickTemplateValues omits a cover whose sub-fields are all empty", () => {
    const values = pickTemplateValues(branches, { cover: { image: "", alt: "", caption: "" } }, new Set(["cover"]))

    expect(values).toEqual({})
  })

  it("pickTemplateValues keeps a cover with a filled sub-field", () => {
    const values = pickTemplateValues(branches, { cover: { image: "", alt: "A tree", caption: "" } }, new Set(["cover"]))

    expect(values).toEqual({ cover: { image: "", alt: "A tree", caption: "" } })
  })

  it("pickTemplateValues keeps a group whose only value is a translation of alt", () => {
    const localizedCover: Branch = {
      ...cover, fields: cover.fields!.map((sub) => (sub.alias === "alt" ? { ...sub, localized: true } : sub)),
    }

    const values = pickTemplateValues([localizedCover], { cover: { image: "", alt: { en: "Tree" } } }, new Set(["cover"]))

    expect(values).toEqual({ cover: { image: "", alt: { en: "Tree" } } })
  })

  it("pickTemplateValues drops a group whose translations are all blank", () => {
    const localizedCover: Branch = {
      ...cover, fields: cover.fields!.map((sub) => (sub.alias === "alt" ? { ...sub, localized: true } : sub)),
    }

    const values = pickTemplateValues([localizedCover], { cover: { image: "", alt: { it: "", en: null } } }, new Set(["cover"]))

    expect(values).toEqual({})
  })
})
