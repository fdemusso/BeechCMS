// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Branch, LocaleConfig } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import { isBlankEditorValue, localeValue, localizedFieldState, withLocaleValue } from "./localized-value"

const CONFIG: LocaleConfig = { locales: ["it", "en"], defaultLocale: "it" }
const TITLE: Branch = { id: "br_01", alias: "title", label: "Title", type: "text", localized: true }
const BODY: Branch = { id: "br_02", alias: "body", label: "Body", type: "richtext", localized: true }
const META: Branch = { id: "br_03", alias: "meta", label: "Meta", type: "json", localized: true }
const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] }
const IMAGE_DOC = { type: "doc", content: [{ type: "image", attrs: { src: "https://cdn.example/x.png" } }] }

describe("localeValue", () => {
  it("reads a legacy plain string as the default-locale value", () => {
    const value = localeValue(TITLE, "Scarpa", "it", CONFIG)

    expect(value).toBe("Scarpa")
  })

  it("reads a legacy plain string as undefined for a non-default locale", () => {
    const value = localeValue(TITLE, "Scarpa", "en", CONFIG)

    expect(value).toBeUndefined()
  })

  it("reads a json object without a registered key as the default locale's value", () => {
    const value = localeValue(META, { url: "u", alt: "a" }, "it", CONFIG)

    expect(value).toEqual({ url: "u", alt: "a" })
  })
})

describe("withLocaleValue", () => {
  it("keeps unregistered stored locales when writing a registered one", () => {
    // Regression guard: removing a language must never drop its translations (brief §2).
    const result = withLocaleValue(TITLE, { fr: "Chaussure", it: "Scarpa" }, "en", "Shoe", CONFIG)

    expect(result).toEqual({ fr: "Chaussure", it: "Scarpa", en: "Shoe" })
  })
})

describe("isBlankEditorValue", () => {
  it("treats every value the editor itself produces for an empty field as blank", () => {
    const blankCases: Array<{ branch: Branch; value: unknown }> = [
      { branch: TITLE, value: "" },
      { branch: TITLE, value: "   " },
      { branch: TITLE, value: null },
      { branch: TITLE, value: undefined },
      { branch: BODY, value: EMPTY_DOC },
      { branch: META, value: "{}" },
      { branch: META, value: "  " },
      { branch: META, value: {} },
    ]

    for (const { branch, value } of blankCases) {
      expect(isBlankEditorValue(branch, value)).toBe(true)
    }
  })

  it("treats an image-only doc and other non-empty content as not blank", () => {
    // IMAGE_DOC in particular: it is content, and treating it as blank would clear an image-only translation.
    const nonBlankCases: Array<{ branch: Branch; value: unknown }> = [
      { branch: BODY, value: IMAGE_DOC },
      { branch: TITLE, value: "x" },
      { branch: META, value: '{"a":1}' },
      { branch: META, value: [] },
    ]

    for (const { branch, value } of nonBlankCases) {
      expect(isBlankEditorValue(branch, value)).toBe(false)
    }
  })
})

describe("isBlankEditorValue for a group", () => {
  const cover = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!.branches.find((branch) => branch.alias === "cover")!

  it("is blank when every sub-field is empty", () => {
    const blank = isBlankEditorValue(cover, { image: "", alt: "", caption: "" })

    expect(blank).toBe(true)
  })

  it("is not blank when a single sub-field has a value", () => {
    const blank = isBlankEditorValue(cover, { image: "", alt: "A tree", caption: "" })

    expect(blank).toBe(false)
  })
})

describe("localizedFieldState", () => {
  it("marks a value missing in the active locale and names the default locale as copy source", () => {
    const state = localizedFieldState(TITLE, { it: "Scarpa" }, "en", CONFIG)

    expect(state).toEqual({ isMissing: true, copyFromLocale: "it" })
  })

  it("offers no copy source when the active locale is the default", () => {
    const state = localizedFieldState(TITLE, { en: "Shoe" }, "it", CONFIG)

    expect(state).toEqual({ isMissing: true, copyFromLocale: null })
  })

  it("marks nothing missing when no locale holds a value", () => {
    const state = localizedFieldState(TITLE, "", "en", CONFIG)

    expect(state).toEqual({ isMissing: false, copyFromLocale: null })
  })
})
