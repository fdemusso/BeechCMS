// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, describe, expect, it, vi } from "vitest"

import { gravatarUrl } from "./gravatar"

describe("gravatarUrl", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("hashes the trimmed, lower-cased email", async () => {
    const url = await gravatarUrl("  Ada@Example.com ")

    expect(url).toBe(await gravatarUrl("ada@example.com"))
    expect(url).toMatch(/^https:\/\/www\.gravatar\.com\/avatar\/[0-9a-f]{64}\?d=mp&s=40$/)
  })

  it("returns null without crypto.subtle, as on plain HTTP outside localhost", async () => {
    vi.stubGlobal("crypto", {})

    await expect(gravatarUrl("ada@example.com")).resolves.toBeNull()
  })
})
