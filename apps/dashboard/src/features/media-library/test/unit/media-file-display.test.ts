// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"

import { formatMediaAllowance, formatMediaBytes, mediaThumbnailUrl } from "../../lib/media-file-display"

const FILE_URL = "/api/media/1700000000-ab12cd34-photo"

describe("mediaThumbnailUrl", () => {
  it.each(["image/jpeg", "image/png", "image/gif", "image/webp"])("appends ?preset=thumbnail for %s", (mimeType) => {
    expect(mediaThumbnailUrl({ url: FILE_URL, mimeType })).toBe(`${FILE_URL}?preset=thumbnail`)
  })

  it.each(["image/svg+xml", "application/pdf", "video/mp4"])("returns null for %s", (mimeType) => {
    expect(mediaThumbnailUrl({ url: FILE_URL, mimeType })).toBeNull()
  })
})

describe("formatMediaBytes", () => {
  it("switches between B, KB, MB and GB at the thresholds of the storage tab", () => {
    expect(formatMediaBytes(1023, "en")).toBe("1,023 B")
    expect(formatMediaBytes(1024, "en")).toBe("1.0 KB")
    expect(formatMediaBytes(1024 * 1024, "en")).toBe("1.0 MB")
    expect(formatMediaBytes(1024 * 1024 * 1024, "en")).toBe("1.00 GB")
  })
})

describe("formatMediaAllowance", () => {
  it("formats the allowance as whole GB in the viewer's locale", () => {
    const tenThousandGb = 10_000 * 1024 * 1024 * 1024

    expect(formatMediaAllowance(10 * 1024 * 1024 * 1024, "en")).toBe("10 GB")
    expect(formatMediaAllowance(tenThousandGb, "de")).toBe("10.000 GB")
  })
})
