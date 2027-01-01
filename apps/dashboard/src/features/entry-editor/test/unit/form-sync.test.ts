// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { formFromServer, isFormOpen, newFormStep, resolveDraft, shouldLoadServerValues, type LoadedForm } from "../../lib/form-sync"

const opening = { reopened: 0, schemaSlug: "posts", entryId: "e1", draftContext: false }
const entry = { id: "e1", slug: "a", status: "published", updated_at: 1, data: { title: "Live", body: "B" } }
const loaded = { opening, entry, draft: undefined }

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
    const drafted = { ...loaded, draft: { data: { title: "Draft" }, updated_at: 1 } }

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
    const form = formFromServer(entry, { data: { title: "Draft" }, updated_at: 1 })

    expect(form).toEqual({ values: { title: "Draft", body: "B" }, status: "published", slug: "a" })
  })
})

describe("isFormOpen", () => {
  it("is true only for the opening the form was loaded for", () => {
    const open = [isFormOpen(null, opening), isFormOpen(loaded, { ...opening }), isFormOpen(loaded, { ...opening, draftContext: true })]

    expect(open).toEqual([false, true, false])
  })
})

describe("resolveDraft", () => {
  const settled = { draftContext: true, isOpen: false, data: { data: { title: "Draft" }, updated_at: 1 }, error: null, isNotFound: false, isPending: false, isFetching: false }

  it("has no draft outside a draft context, whatever the query holds", () => {
    const draft = resolveDraft({ ...settled, draftContext: false })

    expect(draft).toEqual({ state: "ready", draft: undefined })
  })

  it.each([
    { data: undefined, isPending: true, isFetching: true },
    { isFetching: true },
  ])("waits before opening the form for the draft the server holds now: %o", (query) => {
    const draft = resolveDraft({ ...settled, ...query })

    expect(draft).toEqual({ state: "loading" })
  })

  it("treats a missing draft as none, over one still cached", () => {
    const draft = resolveDraft({ ...settled, error: new Error("gone"), isNotFound: true })

    expect(draft).toEqual({ state: "ready", draft: undefined })
  })

  it("fails the opening when the draft cannot be read and none was read before", () => {
    const draft = resolveDraft({ ...settled, data: undefined, error: new Error("offline") })

    expect(draft).toEqual({ state: "failed", message: "offline" })
  })

  it("never takes an open form away for a refetch in progress or failed", () => {
    const open = { ...settled, isOpen: true }

    const drafts = [
      resolveDraft({ ...open, isFetching: true }),
      resolveDraft({ ...open, data: undefined, error: new Error("offline") }),
    ]

    expect(drafts).toEqual([{ state: "ready", draft: { data: { title: "Draft" }, updated_at: 1 } }, { state: "ready", draft: undefined }])
  })
})

describe("newFormStep", () => {
  const branches = [{ alias: "title" }]
  const values = { title: "Preset" }
  const start = { ...opening, entryId: undefined, values }
  const started: LoadedForm = { opening: start, branches }

  it("starts a form that is not open yet", () => {
    const steps = [newFormStep(null, start, branches), newFormStep(loaded, start, branches)]

    expect(steps).toEqual(["start", "start"])
  })

  it("starts over when it is opened on other values or errors", () => {
    const steps = [
      newFormStep(started, { ...start, values: { title: "Preset" } }, branches),
      newFormStep(started, { ...start, errors: [] }, branches),
    ]

    expect(steps).toEqual(["start", "start"])
  })

  it("only extends an open form when the content type changes", () => {
    const step = newFormStep(started, { ...start }, [...branches])

    expect(step).toBe("extend")
  })

  it("keeps an open form whose content type did not change", () => {
    const step = newFormStep(started, { ...start }, branches)

    expect(step).toBe("keep")
  })
})
