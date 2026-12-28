// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { MASK_PLACEHOLDER, type Branch } from "@beechcms/core"
import { describe, expect, it } from "vitest"
import { omitUntouchedMaskedFields } from "../../lib/masked-fields"

const branch = (alias: string, type: string, extra: Partial<Branch> = {}) =>
  ({ id: `br_${alias}`, alias, label: alias, type, policies: { visibility: "masked" }, ...extra }) as Branch

describe("omitUntouchedMaskedFields", () => {
  it("drops every masked value that still is the one the form opened with", () => {
    const branches = [branch("note", "text"), branch("salary", "number"), branch("meta", "json"), branch("rows", "repeater")]
    const opened = { note: MASK_PLACEHOLDER, salary: null, meta: null, rows: null }
    // What the submission builder makes of those untouched values.
    const payload = { note: MASK_PLACEHOLDER, salary: null, meta: {}, rows: null, slug: "a" }

    const result = omitUntouchedMaskedFields(payload, branches, { ...opened }, opened)

    expect(result).toEqual({ slug: "a" })
  })

  it("keeps a masked value the user replaced or emptied", () => {
    const branches = [branch("note", "text"), branch("code", "text"), branch("salary", "number")]
    const opened = { note: MASK_PLACEHOLDER, code: MASK_PLACEHOLDER, salary: null }
    const typed = { note: "new note", code: "", salary: 10 }

    const result = omitUntouchedMaskedFields({ ...typed }, branches, typed, opened)

    expect(result).toEqual(typed)
  })

  it("treats a partly deleted placeholder as untouched", () => {
    const opened = { note: MASK_PLACEHOLDER }
    const typed = { note: MASK_PLACEHOLDER.slice(1) }

    const result = omitUntouchedMaskedFields({ ...typed }, [branch("note", "text")], typed, opened)

    expect(result).toEqual({})
  })

  it("drops the locales of a masked translation patch that still hold the placeholder", () => {
    const branches = [branch("note", "text", { localized: true }), branch("bio", "text", { localized: true })]
    const opened = { note: { it: MASK_PLACEHOLDER, en: MASK_PLACEHOLDER }, bio: { it: MASK_PLACEHOLDER } }
    const form = { note: { it: MASK_PLACEHOLDER, en: "Changed" }, bio: { it: MASK_PLACEHOLDER } }
    const payload = { note: { it: MASK_PLACEHOLDER, en: "Changed" }, bio: { it: MASK_PLACEHOLDER } }

    const result = omitUntouchedMaskedFields(payload, branches, form, opened)

    expect(result).toEqual({ note: { en: "Changed" } })
  })

  it("leaves a field that is not masked alone", () => {
    const opened = { note: "same" }

    const result = omitUntouchedMaskedFields({ ...opened }, [branch("note", "text", { policies: {} })], opened, opened)

    expect(result).toEqual(opened)
  })
})
