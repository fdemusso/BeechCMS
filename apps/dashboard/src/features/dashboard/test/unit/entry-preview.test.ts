// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Branch } from "@beechcms/core"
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

const COVER: Branch = { id: "br_01", alias: "cover", label: "Cover", type: "file", fileOptions: { accept: "image" } }

describe("entryImageUrl", () => {
  it.each(["https://cdn.example.com/oak.webp?w=200", "/media/oak.webp"])("finds %s in any field", (photo) => {
    const url = entryImageUrl(entry({ name: "Oak", photo }), [])

    expect(url).toBe(photo)
  })

  it("is the image field's address even without an extension, before other images", () => {
    const data = { photo: "/media/leaf.webp", cover: "https://cdn.example.com/oak" }

    const url = entryImageUrl(entry(data), [COVER])

    expect(url).toBe("https://cdn.example.com/oak")
  })

  it("looks at the other fields when the image field is empty", () => {
    const url = entryImageUrl(entry({ cover: "", photo: "/media/leaf.webp" }), [COVER])

    expect(url).toBe("/media/leaf.webp")
  })

  it.each([
    ["a plain link", "https://example.com/oak"],
    ["a link to a document", "https://example.com/oak.pdf"],
    ["a title that ends like a file name", "How I named oak.png"],
  ])("is null for %s", (_case, text) => {
    const url = entryImageUrl(entry({ text }), [COVER])

    expect(url).toBeNull()
  })
})
