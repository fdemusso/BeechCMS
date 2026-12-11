// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"

import { MediaUploadError } from "@/lib/upload"
import { classifyUploadFailure, precheckUpload } from "../../lib/upload-failure"

describe("precheckUpload", () => {
  it.each([
    ["a 0-byte file", { size: 0, type: "image/png" }, "empty"],
    ["an executable", { size: 10, type: "application/x-msdownload" }, "type_not_allowed"],
    ["a PNG", { size: 10, type: "image/png" }, null],
  ])("maps %s to its refusal", (_label, file, expected) => {
    expect(precheckUpload(file)).toBe(expected)
  })
})

describe("classifyUploadFailure", () => {
  it.each([
    ["a presign 400", new MediaUploadError("presign", 400, null), "too_large"],
    ["a storage failure", new MediaUploadError("storage", 500, null), "storage"],
    ["a storage network error", new MediaUploadError("storage", null, null), "storage"],
    ["a confirm 404 media_folder_not_found", new MediaUploadError("confirm", 404, "media_folder_not_found"), "folder_gone"],
    ["a confirm 400", new MediaUploadError("confirm", 400, null), "content_refused"],
    ["a plain Error", new Error("boom"), "unknown"],
  ])("maps %s to its reason", (_label, error, expected) => {
    expect(classifyUploadFailure(error)).toBe(expected)
  })
})
