// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { entryImageUrl, entryTitle } from "@/features/dashboard/lib/entry-preview"

function entry(data: Record<string, unknown>) {
  return { id: "entry-1", slug: "oak", status: "draft", data, created_at: 0, updated_at: 0 }
}

describe("entryTitle", () => {
  it("is the first text that is not blank", () => {
    const title = entryTitle(entry({ quantity: 3, subtitle: "  ", name: "Oak", other: "Elm" }))

    expect(title).toBe("Oak")
  })

  it("is the id when the entry has no text", () => {
    const title = entryTitle(entry({ quantity: 3 }))

    expect(title).toBe("entry-1")
  })
})

describe("entryImageUrl", () => {
  it.each(["https://cdn.example.com/oak", "/media/oak.webp?w=200"])("finds %s", (cover) => {
    const url = entryImageUrl(entry({ name: "Oak", cover }))

    expect(url).toBe(cover)
  })

  it("is null when no value is a link or an image file", () => {
    const url = entryImageUrl(entry({ name: "Oak", manual: "oak.pdf" }))

    expect(url).toBeNull()
  })
})
