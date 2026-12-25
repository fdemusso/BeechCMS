// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { readMediaLibraryViewMode, writeMediaLibraryViewMode } from "../../lib/view-mode-storage"

describe("media library view mode storage", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("reads grid when nothing is stored", () => {
    const mode = readMediaLibraryViewMode()

    expect(mode).toBe("grid")
  })

  it("reads back a written list", () => {
    writeMediaLibraryViewMode("list")

    const mode = readMediaLibraryViewMode()

    expect(mode).toBe("list")
  })

  it("reads grid when getItem throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })

    const mode = readMediaLibraryViewMode()

    expect(mode).toBe("grid")
  })

  it("does not propagate a throwing setItem", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })

    expect(() => writeMediaLibraryViewMode("list")).not.toThrow()
  })
})
