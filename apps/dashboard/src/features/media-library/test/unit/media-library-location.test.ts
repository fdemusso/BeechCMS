// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"

import {
  DEFAULT_MEDIA_LIBRARY_LOCATION,
  isFilteredLocation,
  parseMediaLibraryLocation,
  toMediaLibrarySearchParams,
  type MediaLibraryLocation,
} from "../../lib/media-library-location"

const FOLDER_ID = "7d1c2b3a-4e5f-4a6b-8c9d-0e1f2a3b4c5d"

describe("parseMediaLibraryLocation", () => {
  it("returns the default location for empty params", () => {
    const location = parseMediaLibraryLocation(new URLSearchParams())

    expect(location).toEqual(DEFAULT_MEDIA_LIBRARY_LOCATION)
  })

  it.each([
    ["an unknown type", "type=spreadsheet"],
    ["an unknown sort", "sort=colour"],
    ["a malformed order", "order=sideways"],
  ])("%s falls back to the default", (_label, query) => {
    const location = parseMediaLibraryLocation(new URLSearchParams(query))

    expect(location).toEqual(DEFAULT_MEDIA_LIBRARY_LOCATION)
  })

  it("orders by name ascending and by anything else descending when order is missing", () => {
    const byName = parseMediaLibraryLocation(new URLSearchParams("sort=name"))
    const bySize = parseMediaLibraryLocation(new URLSearchParams("sort=size"))

    expect(byName.order).toBe("asc")
    expect(bySize.order).toBe("desc")
  })

  it("reads folder=root and an empty folder as the library root", () => {
    const root = parseMediaLibraryLocation(new URLSearchParams("folder=root"))
    const empty = parseMediaLibraryLocation(new URLSearchParams("folder="))

    expect(root.folderId).toBeNull()
    expect(empty.folderId).toBeNull()
  })

  it("trims the search term and cuts it to the server's maximum", () => {
    const location = parseMediaLibraryLocation(new URLSearchParams({ q: `  ${"a".repeat(150)}  ` }))

    expect(location.search).toBe("a".repeat(100))
  })
})

describe("toMediaLibrarySearchParams", () => {
  it("serializes the default location to an empty string", () => {
    const params = toMediaLibrarySearchParams(DEFAULT_MEDIA_LIBRARY_LOCATION)

    expect(params.toString()).toBe("")
  })

  it("parse(serialize(location)) returns the same location for a folder, search, type and non-default sort", () => {
    const location: MediaLibraryLocation = { folderId: FOLDER_ID, search: "logo", type: "image", sort: "size", order: "asc" }

    const roundTripped = parseMediaLibraryLocation(toMediaLibrarySearchParams(location))

    expect(roundTripped).toEqual(location)
  })
})

describe("isFilteredLocation", () => {
  it("is true for a search or a type and false for a folder alone", () => {
    expect(isFilteredLocation({ ...DEFAULT_MEDIA_LIBRARY_LOCATION, search: "logo" })).toBe(true)
    expect(isFilteredLocation({ ...DEFAULT_MEDIA_LIBRARY_LOCATION, type: "video" })).toBe(true)
    expect(isFilteredLocation({ ...DEFAULT_MEDIA_LIBRARY_LOCATION, folderId: FOLDER_ID })).toBe(false)
  })
})
