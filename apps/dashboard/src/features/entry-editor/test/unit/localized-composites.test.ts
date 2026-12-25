// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Branch, LocaleConfig } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import { buildCompositePatch } from "../../lib/localized-composites"

const CONFIG: LocaleConfig = { locales: ["it", "en"], defaultLocale: "it" }
const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
const canonicalCover = posts.branches.find((branch) => branch.alias === "cover")!
const canonicalGallery = posts.branches.find((branch) => branch.alias === "gallery")!

function withLocalizedAlt(branch: Branch, extra: readonly Branch[] = []): Branch {
  const fields = branch.fields!.map((sub) => (sub.alias === "alt" ? { ...sub, localized: true } : sub))
  return { ...branch, fields: [...fields, ...extra] }
}

// The canonical cover has no richtext or json sub-field, so the copy adds one of each.
const COVER = withLocalizedAlt(canonicalCover, [
  { id: "br_12d", alias: "story", label: "Story", type: "richtext", localized: true },
  { id: "br_12e", alias: "credits", label: "Credits", type: "json", localized: true },
])
const GALLERY = withLocalizedAlt(canonicalGallery)
const IMAGE = "/api/media/tree.png"
const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] }
const TEXT_DOC = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Once" }] }] }

describe("buildCompositePatch for a group", () => {
  it("sends only the changed language of alt and keeps the image", () => {
    const opened = { image: IMAGE, alt: { it: "Albero", en: "Tree" } }

    const patch = buildCompositePatch(COVER, { image: IMAGE, alt: { it: "Albero", en: "Oak" } }, opened, CONFIG)

    expect(patch).toEqual({ image: IMAGE, alt: { en: "Oak" } })
  })

  it("omits alt when no language changed, leaving only the non-localized sub-fields", () => {
    const opened = { image: IMAGE, caption: "c", alt: { it: "Albero" } }

    const patch = buildCompositePatch(COVER, { ...opened }, opened, CONFIG)

    expect(patch).toEqual({ image: IMAGE, caption: "c" })
  })

  it("sends null for a language that was cleared", () => {
    const opened = { alt: { it: "Albero", en: "Tree" } }

    const patch = buildCompositePatch(COVER, { alt: { it: "Albero", en: "" } }, opened, CONFIG)

    expect(patch).toEqual({ alt: { en: null } })
  })

  it("omits a language edited back to its opened value", () => {
    const opened = { alt: { it: "Albero", en: "Tree" } }

    const patch = buildCompositePatch(COVER, { alt: { en: "Tree", it: "Quercia" } }, opened, CONFIG)

    expect(patch).toEqual({ alt: { it: "Quercia" } })
  })

  it("omits a dictionary that holds only unregistered locales", () => {
    const patch = buildCompositePatch(COVER, { image: IMAGE, alt: { fr: "Arbre" } }, {}, CONFIG)

    expect(patch).toEqual({ image: IMAGE })
  })

  it("reads an opened plain value as the default locale, so adding English sends English only", () => {
    const opened = { alt: "Albero" }

    const patch = buildCompositePatch(COVER, { alt: { it: "Albero", en: "Tree" } }, opened, CONFIG)

    expect(patch).toEqual({ alt: { en: "Tree" } })
  })

  it.each([
    ["null", null],
    ["an empty string", ""],
  ])("passes %s through unchanged", (_name, value) => {
    const patch = buildCompositePatch(COVER, value, { alt: { it: "Albero" } }, CONFIG)

    expect(patch).toBe(value)
  })

  it("sends json text as parsed JSON and omits it when it equals the opened value", () => {
    const opened = { credits: { it: { by: "Ada" } } }

    const patch = buildCompositePatch(COVER, { credits: { it: '{"by":"Ada"}', en: '{"by":"Bob"}' } }, opened, CONFIG)

    expect(patch).toEqual({ credits: { en: { by: "Bob" } } })
  })

  it("sends null, not an empty doc, for a cleared richtext translation", () => {
    const opened = { story: { en: TEXT_DOC } }

    const patch = buildCompositePatch(COVER, { story: { en: EMPTY_DOC } }, opened, CONFIG)

    expect(patch).toEqual({ story: { en: null } })
  })
})

describe("buildCompositePatch for a repeater", () => {
  const first = { _id: "row-1", image: IMAGE, alt: { it: "Uno" } }
  const second = { _id: "row-2", image: IMAGE, alt: { it: "Due", en: "Two" } }

  it("pairs rows by _id after a move, so an unchanged row sends its _id and image without alt", () => {
    const value = [{ ...second, alt: { it: "Due", en: "Second" } }, first]

    const patch = buildCompositePatch(GALLERY, value, [first, second], CONFIG)

    expect(patch).toEqual([
      { _id: "row-2", image: IMAGE, alt: { en: "Second" } },
      { _id: "row-1", image: IMAGE },
    ])
  })

  it("sends every filled language of a row whose _id was not opened, and no null", () => {
    const added = { _id: "row-3", image: IMAGE, alt: { it: "Tre", en: "" } }

    const patch = buildCompositePatch(GALLERY, [added], [first], CONFIG)

    expect(patch).toEqual([{ _id: "row-3", image: IMAGE, alt: { it: "Tre" } }])
  })

  it("leaves out a removed row and keeps the order of the current list", () => {
    const patch = buildCompositePatch(GALLERY, [second], [first, second], CONFIG)

    expect(patch).toEqual([{ _id: "row-2", image: IMAGE }])
  })

  it("leaves the current value and the opened value unmodified", () => {
    const value = [{ _id: "row-1", image: IMAGE, alt: { it: "Uno", en: "One" } }]
    const opened = [{ _id: "row-1", image: IMAGE, alt: { it: "Uno" } }]
    const snapshot = JSON.stringify({ value, opened })

    buildCompositePatch(GALLERY, value, opened, CONFIG)

    expect(JSON.stringify({ value, opened })).toBe(snapshot)
  })
})
