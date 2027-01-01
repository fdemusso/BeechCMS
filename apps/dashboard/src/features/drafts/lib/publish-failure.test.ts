// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { ApiError } from "@/lib/http/api-error"
import { publishFailure } from "./publish-failure"

const INVALID = "https://beechcms.dev/problems/content-validation-failed"

describe("publishFailure", () => {
  it.each([
    ["an entry changed since the draft", new ApiError(409, { type: "https://beechcms.dev/problems/draft-publish-conflict" }), { kind: "conflict" }],
    ["two empty required fields", new ApiError(400, { type: INVALID, errors: [{ field: "title" }, { field: "cover.alt" }] }), { kind: "incomplete", count: 2 }],
    ["a 400 that names no field", new ApiError(400, { type: INVALID, errors: [] }), { kind: "failed" }],
    ["fields on another status", new ApiError(422, { errors: [{ field: "title" }] }), { kind: "failed" }],
    ["a network failure", new TypeError("Failed to fetch"), { kind: "failed" }],
  ])("%s", (_case, error, expected) => {
    const failure = publishFailure(error)

    expect(failure).toEqual(expected)
  })
})
