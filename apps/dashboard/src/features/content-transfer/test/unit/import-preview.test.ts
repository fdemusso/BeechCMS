// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { defineSeed } from "@beechcms/core"

import { previewImport } from "../../lib/import-preview"

const postsSeed = defineSeed({
  slug: "posts",
  label: "Posts",
  displayNameAlias: "title",
  branches: [{ id: "br_01", alias: "title", label: "Title", type: "text" }],
})

describe("previewImport", () => {
  it("names the CSV columns the import drops and keeps a quoted newline inside its row", () => {
    const text = 'title,slug,views\r\n"Multi\nLine",multi,3\r\n'

    const preview = previewImport(text, "csv", postsSeed, true)

    expect(preview.ignored).toEqual(["views"])
    expect(preview.rows).toEqual([["Multi\nLine", "multi", "3"]])
  })

  it("takes a prefixed confidential column as known and names the one the import refuses", () => {
    const peopleSeed = defineSeed({
      slug: "people",
      label: "People",
      displayNameAlias: "title",
      branches: [
        { id: "br_01", alias: "title", label: "Title", type: "text" },
        { id: "br_02", alias: "email", label: "Email", type: "text", policies: { classification: "confidential" } },
      ],
    })

    const accepted = previewImport("title,confidential:email\r\nAda,ada@example.com\r\n", "csv", peopleSeed, true)
    const refused = previewImport('{"confidential:title":"Ada"}\n', "ndjson", peopleSeed, true)

    expect(accepted).toMatchObject({ ignored: [], refused: null })
    expect(refused).toMatchObject({ ignored: [], refused: "title" })
  })

  it("leaves out the record a truncated head cuts in half", () => {
    const text = "title\r\nWhole\r\nHal"

    const preview = previewImport(text, "csv", postsSeed, false)

    expect(preview.rows).toEqual([["Whole"]])
  })

  it("counts NDJSON lines that are not an object and still previews the others", () => {
    const text = 'nope\n{"title":"A","tags":["x"]}\n'

    const preview = previewImport(text, "ndjson", postsSeed, true)

    expect(preview.invalidRows).toBe(1)
    expect(preview.rows).toEqual([["A", '["x"]']])
  })
})
