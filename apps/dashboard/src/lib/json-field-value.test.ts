// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Branch } from "@beechcms/core"
import { hasInvalidJsonText, parseJsonFieldValue } from "./json-field-value"

const JSON_FIELD = { id: "br_01", alias: "meta", label: "Meta", type: "json" } as Branch
const TITLE = { id: "br_02", alias: "title", label: "Title", type: "text" } as Branch
const GROUP = { id: "br_03", alias: "seo", label: "SEO", type: "group", fields: [TITLE, JSON_FIELD] } as Branch
const REPEATER = { id: "br_04", alias: "rows", label: "Rows", type: "repeater", fields: [TITLE, JSON_FIELD] } as Branch

describe("parseJsonFieldValue", () => {
  it.each([
    ["the text of a json field", JSON_FIELD, "[1]", [1]],
    ["a json value that is already parsed", JSON_FIELD, { a: 1 }, { a: 1 }],
    ["blank text, as the caller's empty value", JSON_FIELD, "  ", null],
    ["text that is not JSON, kept as typed", JSON_FIELD, '{"a":', '{"a":'],
    ["only the json sub-field of a group", GROUP, { title: "1", meta: "1" }, { title: "1", meta: 1 }],
    ["the json sub-field of every repeater row", REPEATER, [{ meta: "{}" }, { meta: "[]" }], [{ meta: {} }, { meta: [] }]],
    ["any other field, untouched", TITLE, '{"a":1}', '{"a":1}'],
  ])("returns %s", (_label, branch, value, expected) => {
    const parsed = parseJsonFieldValue(branch, value, null)

    expect(parsed).toEqual(expected)
  })
})

describe("hasInvalidJsonText", () => {
  it.each([
    ["broken text in a json field", JSON_FIELD, "{", true],
    ["blank text", JSON_FIELD, " ", false],
    ["valid text", JSON_FIELD, "{}", false],
    ["broken text in a group", GROUP, { title: "ok", meta: "{" }, true],
    ["broken text in the second repeater row", REPEATER, [{ meta: "{}" }, { meta: "{" }], true],
    ["a brace in a text field", TITLE, "{", false],
  ])("answers for %s", (_label, branch, value, expected) => {
    const isInvalid = hasInvalidJsonText(branch, value)

    expect(isInvalid).toBe(expected)
  })
})
