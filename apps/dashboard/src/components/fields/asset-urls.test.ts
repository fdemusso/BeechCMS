// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import {
  appendUniqueUrl,
  displayAssetUrls,
  fileNameOf,
  isValidMediaUrl,
  moveItem,
  parseAssetListValue,
} from "./asset-urls"

describe("fileNameOf", () => {
  it.each([
    ["https://cdn.example.com/docs/price%20list.pdf?v=2#page=3", "price list.pdf"],
    ["https://cdn.example.com/100%.pdf", "100%.pdf"],
    ["https://cdn.example.com/", "https://cdn.example.com/"],
  ])("names %s as %s", (url, expected) => {
    const name = fileNameOf(url)

    expect(name).toBe(expected)
  })
})

describe("isValidMediaUrl", () => {
  it.each([
    ["https://cdn.example.com/a.png", true],
    ["/media/a.png", true],
    ["   ", false],
    ["ftp://example.com/a.png", false],
    ["javascript:alert(1)", false],
    ["data:image/png;base64,AAAA", false],
  ])("answers for %j with %s", (url, expected) => {
    const isValid = isValidMediaUrl(url)

    expect(isValid).toBe(expected)
  })
})

describe("parseAssetListValue", () => {
  it("reads URLs and objects with a url, without duplicates or refused links", () => {
    const urls = parseAssetListValue([" /media/a.png ", { url: "/media/b.png" }, "/media/a.png", "ftp://x/c.png", null, 3])

    expect(urls).toEqual(["/media/a.png", "/media/b.png"])
  })

  it("reads a list stored as JSON text", () => {
    const urls = parseAssetListValue('["/media/a.png","/media/b.png"]')

    expect(urls).toEqual(["/media/a.png", "/media/b.png"])
  })
})

describe("displayAssetUrls", () => {
  it("keeps a stored link the editor would refuse", () => {
    const urls = displayAssetUrls(["ftp://example.com/a.png", { url: " /media/b.png " }, "", 3])

    expect(urls).toEqual(["ftp://example.com/a.png", "/media/b.png"])
  })
})

describe("appendUniqueUrl", () => {
  it("leaves the list as it is when the URL is already there", () => {
    const urls = appendUniqueUrl(["/a.png", "/b.png"], "/a.png")

    expect(urls).toEqual(["/a.png", "/b.png"])
  })
})

describe("moveItem", () => {
  it.each([
    [0, 2, ["b", "c", "a"]],
    [2, 0, ["c", "a", "b"]],
    [0, -1, ["a", "b", "c"]],
    [2, 3, ["a", "b", "c"]],
  ])("moves the item at %i to %i", (from, to, expected) => {
    const list = moveItem(["a", "b", "c"], from, to)

    expect(list).toEqual(expected)
  })
})
