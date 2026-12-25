// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Branch, LocaleConfig } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import {
  buildLocalizedPatch,
  findInvalidLocalizedJson,
  foldFieldErrors,
  localeCompletion,
  localizedFieldStates,
  markTouched,
  projectLocale,
  touchedLocalesOf,
} from "../../lib/localized-form"

const CONFIG: LocaleConfig = { locales: ["it", "en"], defaultLocale: "it" }
const TITLE: Branch = { id: "br_01", alias: "title", label: "Title", type: "text", localized: true }
const BODY: Branch = { id: "br_02", alias: "body", label: "Body", type: "richtext", localized: true }
const META: Branch = { id: "br_03", alias: "meta", label: "Meta", type: "json", localized: true }
const SKU: Branch = { id: "br_04", alias: "sku", label: "SKU", type: "text" }
const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
/** A canonical composite with its `alt` localized; the canonical seeds have no localized sub-field. */
function withLocalizedAlt(alias: "cover" | "gallery"): Branch {
  const branch = posts.branches.find((candidate) => candidate.alias === alias)!
  return { ...branch, fields: branch.fields!.map((sub) => (sub.alias === "alt" ? { ...sub, localized: true } : sub)) }
}
const COVER = withLocalizedAlt("cover")
const GALLERY = withLocalizedAlt("gallery")
const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] }
const IMAGE_DOC = { type: "doc", content: [{ type: "image", attrs: { src: "https://cdn.example/x.png" } }] }

describe("projectLocale", () => {
  it("replaces only localized aliases with their locale value, leaving other fields unchanged", () => {
    const formData = { title: { it: "Scarpa", en: "Shoe" }, sku: "S-1" }

    const view = projectLocale([TITLE, SKU], formData, "en", CONFIG)

    expect(view).toEqual({ title: "Shoe", sku: "S-1" })
  })
})

describe("markTouched", () => {
  it("returns the same object when the locale is already recorded", () => {
    const touched = { title: ["en"] }

    const result = markTouched(touched, "title", "en")

    expect(result).toBe(touched)
  })

  it("adds the locale when not already recorded", () => {
    const result = markTouched({}, "title", "en")

    expect(result).toEqual({ title: ["en"] })
  })
})

describe("touchedLocalesOf", () => {
  it("records every locale key of a pre-filled localized dictionary, per alias", () => {
    const values = { title: { it: "Scarpa", en: "Shoe" }, body: { en: EMPTY_DOC } }

    const touched = touchedLocalesOf([TITLE, BODY], values)

    expect(touched).toEqual({ title: ["it", "en"], body: ["en"] })
  })

  it("ignores non-localized aliases, absent aliases and non-dictionary values", () => {
    const values = { sku: { it: "S-1" }, title: "Scarpa" }

    const touched = touchedLocalesOf([TITLE, BODY, SKU], values)

    expect(touched).toEqual({})
  })
})

describe("buildLocalizedPatch", () => {
  it("omits a localized branch with no touched locale", () => {
    // Regression guard for carried-in (a)/(b): a top-level null clears every locale, and an untouched empty
    // doc would be stored as a translation.
    const formData = { body: EMPTY_DOC }

    const patch = buildLocalizedPatch([BODY], formData, {}, CONFIG)

    expect(patch).not.toHaveProperty("body")
  })

  it("sends only touched locales", () => {
    const formData = { title: { it: "Scarpa", en: "Shoe" } }

    const patch = buildLocalizedPatch([TITLE], formData, { title: ["en"] }, CONFIG)

    expect(patch).toEqual({ title: { en: "Shoe" } })
  })

  it("turns a touched blank value into null", () => {
    const formData = { title: { en: "  " }, body: { en: EMPTY_DOC } }

    const patch = buildLocalizedPatch([TITLE, BODY], formData, { title: ["en"], body: ["en"] }, CONFIG)

    expect(patch).toEqual({ title: { en: null }, body: { en: null } })
  })

  it("parses json text for a touched translation", () => {
    const formData = { meta: { en: '{"a":1}' } }

    const patch = buildLocalizedPatch([META], formData, { meta: ["en"] }, CONFIG)

    expect(patch).toEqual({ meta: { en: { a: 1 } } })
  })

  it("ignores an unregistered touched locale", () => {
    const formData = { title: { fr: "Chaussure" } }

    const patch = buildLocalizedPatch([TITLE], formData, { title: ["fr"] }, CONFIG)

    expect(patch).toEqual({})
  })
})

describe("findInvalidLocalizedJson", () => {
  it("finds a touched translation holding text that is not valid JSON", () => {
    const formData = { meta: { en: "{bad" } }

    const result = findInvalidLocalizedJson([META], formData, { meta: ["en"] }, CONFIG)

    expect(result).toEqual({ label: "Meta", locale: "en" })
  })

  it("ignores invalid JSON in an untouched translation", () => {
    const formData = { meta: { en: "{bad" } }

    const result = findInvalidLocalizedJson([META], formData, {}, CONFIG)

    expect(result).toBeNull()
  })
})

describe("localeCompletion", () => {
  it("counts, per locale, how many localized branches hold a non-blank value", () => {
    const formData = { title: { it: "Scarpa", en: "Shoe" }, body: { it: IMAGE_DOC }, meta: {} }

    const completion = localeCompletion([TITLE, BODY, META, SKU], formData, CONFIG)

    expect(completion).toEqual({
      it: { filled: 2, total: 3 },
      en: { filled: 1, total: 3 },
    })
  })

  it("counts a group sub-field and one slot per repeater row when they hold a value in some language", () => {
    const formData = {
      cover: { alt: { it: "Albero", en: "Tree" } },
      gallery: [{ _id: "a", alt: { it: "Uno" } }, { _id: "b", alt: { fr: "Deux" } }],
    }

    const completion = localeCompletion([COVER, GALLERY], formData, CONFIG)

    expect(completion).toEqual({
      it: { filled: 2, total: 3 },
      en: { filled: 1, total: 3 },
    })
  })

  it("does not count a sub-field that is blank in every language", () => {
    const formData = { cover: { alt: "" }, gallery: [{ _id: "a", alt: { it: "", en: null } }] }

    const completion = localeCompletion([COVER, GALLERY], formData, CONFIG)

    expect(completion).toEqual({ it: { filled: 0, total: 0 }, en: { filled: 0, total: 0 } })
  })
})

describe("localizedFieldStates", () => {
  it("marks a field missing in the active locale with a copy-from-default source when the default has a value", () => {
    const formData = { title: { it: "Scarpa" } }

    const states = localizedFieldStates([TITLE], formData, "en", CONFIG)

    expect(states.title).toEqual({ isMissing: true, copyFromLocale: "it" })
  })

  it("marks a field missing in the default locale with no copy source", () => {
    const formData = { title: { en: "Shoe" } }

    const states = localizedFieldStates([TITLE], formData, "it", CONFIG)

    expect(states.title).toEqual({ isMissing: true, copyFromLocale: null })
  })

  it("marks a field not missing when it holds no value in any locale", () => {
    const states = localizedFieldStates([TITLE], {}, "en", CONFIG)

    expect(states.title).toEqual({ isMissing: false, copyFromLocale: null })
  })
})

describe("foldFieldErrors", () => {
  it("maps a locale-suffixed error to its field, prefixed by the upper-cased locale", () => {
    const errors = [
      { field: "title.en", message: "Too long" },
      { field: "sku", message: "Required" },
    ]

    const mapped = foldFieldErrors(errors, [TITLE, SKU])

    expect(mapped).toEqual({ title: "EN: Too long", sku: "Required" })
  })

  it("keeps a non-locale suffix verbatim", () => {
    const errors = [{ field: "title.xx_bad", message: "Invalid" }]

    const mapped = foldFieldErrors(errors, [TITLE])

    expect(mapped).toEqual({ "title.xx_bad": "Invalid" })
  })

  it("maps cover.alt.en to cover.alt and gallery[0].alt.en to gallery[0].alt, prefixed by EN", () => {
    const errors = [
      { field: "cover.alt.en", message: "Too long" },
      { field: "gallery[0].alt.en", message: "Too short" },
    ]

    const mapped = foldFieldErrors(errors, [COVER, GALLERY])

    expect(mapped).toEqual({ "cover.alt": "EN: Too long", "gallery[0].alt": "EN: Too short" })
  })

  it("keeps cover.image.en verbatim because image is not localized", () => {
    const errors = [{ field: "cover.image.en", message: "Invalid" }]

    const mapped = foldFieldErrors(errors, [COVER])

    expect(mapped).toEqual({ "cover.image.en": "Invalid" })
  })
})
