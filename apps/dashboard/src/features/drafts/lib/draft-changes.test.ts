// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Branch, Seed } from "@beechcms/core"

import { draftChanges } from "./draft-changes"

const seed: Seed = {
  slug: "posts",
  label: "Post",
  displayNameAlias: "title",
  branches: [
    { id: "br_01", alias: "title", label: "Title", type: "text", localized: true },
    { id: "br_02", alias: "body", label: "Body", type: "text" },
    { id: "br_03", alias: "tags", label: "Tags", type: "tags" },
    { id: "br_04", alias: "secret", label: "Secret", type: "text", policies: { visibility: "hidden" } },
  ] as Branch[],
}

describe("draftChanges", () => {
  it("lists one change per language of a localized field that differs", () => {
    const current = { title: { en: "Hello", it: "Ciao" } }
    const draft = { title: { en: "Hello", it: "Salve" } }

    const changes = draftChanges(seed, current, draft)

    expect(changes).toMatchObject([{ key: "title.it", locale: "it", current: "Ciao", draft: "Salve" }])
  })

  it("ignores untouched fields, equal values, empty forms and hidden fields", () => {
    const current = { body: "Same", tags: null, secret: "a" }
    const draft = { tags: [], secret: "b" }

    const changes = draftChanges(seed, current, draft)

    expect(changes).toEqual([])
  })

  it("reports a field the draft empties", () => {
    const current = { body: "Text" }
    const draft = { body: null }

    const changes = draftChanges(seed, current, draft)

    expect(changes).toMatchObject([{ key: "body", current: "Text", draft: null }])
  })
})
