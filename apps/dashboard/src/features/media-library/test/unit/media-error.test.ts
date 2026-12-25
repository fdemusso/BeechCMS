// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"

import { ApiError } from "@/lib/http/api-error"
import { readInUseRefusal, readRefusedKeys } from "../../lib/media-error"

const USAGE_TOKEN = "b".repeat(64)
const IN_USE_BODY = { error: "media_file_in_use", files: [{ key: "a.png", total: 1, sources: [], hiddenCount: 1 }], usageToken: USAGE_TOKEN }

describe("readInUseRefusal", () => {
  it("returns the refusal of a 409 media_file_in_use ApiError", () => {
    const error = new ApiError(409, IN_USE_BODY)

    const refusal = readInUseRefusal(error)

    expect(refusal?.usageToken).toBe(USAGE_TOKEN)
    expect(refusal?.files).toHaveLength(1)
  })

  it.each([
    ["a 403 refusal", new ApiError(403, { error: "media_delete_forbidden" })],
    ["a plain Error", new Error("boom")],
    ["a 409 without a usageToken", new ApiError(409, { error: "media_file_in_use" })],
  ])("returns null for %s", (_label, error) => {
    const refusal = readInUseRefusal(error)

    expect(refusal).toBeNull()
  })
})

describe("readRefusedKeys", () => {
  it.each([
    ["a 403 media_delete_forbidden", new ApiError(403, { error: "media_delete_forbidden", keys: ["a.png", "b.png"] } as never)],
    ["a 404 media_file_not_found", new ApiError(404, { error: "media_file_not_found", keys: ["a.png", "b.png"] } as never)],
  ])("returns the keys of %s", (_label, error) => {
    const keys = readRefusedKeys(error)

    expect(keys).toEqual(["a.png", "b.png"])
  })

  it.each([
    ["a refusal without keys", new ApiError(403, { error: "media_delete_forbidden" })],
    ["a refusal whose keys are not strings", new ApiError(404, { error: "media_file_not_found", keys: [1, 2] } as never)],
    ["another media refusal", new ApiError(409, { error: "media_file_in_use", keys: ["a.png"] } as never)],
    ["a plain Error", new Error("boom")],
  ])("returns an empty list for %s", (_label, error) => {
    const keys = readRefusedKeys(error)

    expect(keys).toEqual([])
  })
})
