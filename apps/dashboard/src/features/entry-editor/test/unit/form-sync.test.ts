// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { formFromServer, shouldLoadServerValues, type LoadedForm } from "../../lib/form-sync"

const opening = { reopened: 0, schemaSlug: "posts", entryId: "e1", draftContext: false }
const entry = { id: "e1", slug: "a", status: "published", updated_at: 1, data: { title: "Live", body: "B" } }
const loaded: LoadedForm = { opening, entry, draft: undefined }

describe("shouldLoadServerValues", () => {
  it("loads a form that has no server values yet, dirty or not", () => {
    const load = shouldLoadServerValues(null, loaded, true)

    expect(load).toBe(true)
  })

  it.each([
    { entryId: "e2" },
    { draftContext: true },
    { reopened: 1 },
    { schemaSlug: "pages" },
  ])("loads another opening over unsaved edits: %o", (change) => {
    const load = shouldLoadServerValues(loaded, { ...loaded, opening: { ...opening, ...change } }, true)

    expect(load).toBe(true)
  })

  it("follows newer server data only while nothing was changed", () => {
    const newer = { ...loaded, entry: { ...entry, updated_at: 2 } }
    const drafted = { ...loaded, draft: { title: "Draft" } }

    const decisions = [newer, drafted].flatMap((next) => [
      shouldLoadServerValues(loaded, next, false),
      shouldLoadServerValues(loaded, next, true),
    ])

    expect(decisions).toEqual([true, false, true, false])
  })

  it("keeps a form whose server data did not change", () => {
    const load = shouldLoadServerValues(loaded, { ...loaded, opening: { ...opening } }, false)

    expect(load).toBe(false)
  })
})

describe("formFromServer", () => {
  it("lays the draft over the live values and keeps the live entry's envelope", () => {
    const form = formFromServer(entry, { title: "Draft" })

    expect(form).toEqual({ values: { title: "Draft", body: "B" }, status: "published", slug: "a" })
  })
})
