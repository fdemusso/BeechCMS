// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { ApiError } from "@/lib/http/api-error"
import { draftFailure, isDraftNotFound, liveSaveFailure } from "../../lib/save-failure"

const problem = (code: string) => `https://beechcms.dev/problems/${code}`
const errors = [{ field: "title", message: "Required" }]

describe("liveSaveFailure", () => {
  it.each([
    ["an entry changed since it was opened", new ApiError(409, { type: problem("content-update-conflict") }), { kind: "updateConflict" }],
    ["a slug already in use", new ApiError(409, { type: problem("content-slug-conflict") }), { kind: "slugDuplicate" }],
    ["rejected fields", new ApiError(400, { errors }), { kind: "invalid", errors }],
    ["a 400 that names no field", new ApiError(400, { errors: [] }, "Bad request"), { kind: "other", message: "Bad request" }],
    ["a network failure", new Error("Failed to fetch"), { kind: "other", message: "Failed to fetch" }],
    ["something that is not an error", { status: 500 }, { kind: "other", message: null }],
  ])("tells %s apart", (_name, error, expected) => {
    const failure = liveSaveFailure(error)

    expect(failure).toEqual(expected)
  })
})

describe("draftFailure", () => {
  it.each([
    ["a save conflict by reloading", "draft-save-conflict", "reload"],
    ["a publish conflict by discarding the draft", "draft-publish-conflict", "discard"],
  ])("recovers from %s", (_name, code, recovery) => {
    const failure = draftFailure(new ApiError(409, { type: problem(code), detail: "Explained" }))

    expect(failure).toEqual({ kind: "conflict", recovery, detail: "Explained" })
  })

  it.each([
    ["rejected fields", new ApiError(400, { errors }), { kind: "invalid", errors }],
    ["an unknown conflict", new ApiError(409, null, "Conflict"), { kind: "other", message: "Conflict" }],
    ["something that is not an error", { status: 500 }, { kind: "other", message: null }],
  ])("tells %s apart", (_name, error, expected) => {
    const failure = draftFailure(error)

    expect(failure).toEqual(expected)
  })
})

describe("isDraftNotFound", () => {
  it.each([["draft-not-found", true], ["draft-save-conflict", false]])("reads the problem code %s as %s", (code, expected) => {
    const isNotFound = isDraftNotFound(new ApiError(404, { type: problem(code) }))

    expect(isNotFound).toBe(expected)
  })
})
