// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { MASK_PLACEHOLDER, type Branch } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import {
  buildDraftPayload,
  buildEntryPayload,
  createInitialFormData,
  findInvalidJsonLabel,
  getInitialStatus,
  newEntrySlug,
  type EntryForm,
} from "../../lib/entry-payload"

const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
const title = posts.branches.find((branch) => branch.alias === "title")!
const localizedTitle: Branch = { ...title, localized: true }
// The canonical set has no json branch.
const settings: Branch = { id: "br_90", alias: "settings", label: "Settings", type: "json" }
const localeConfig = { locales: ["it", "en"], defaultLocale: "it" }

function formWith(overrides: Partial<EntryForm>): EntryForm {
  return {
    branches: [title],
    isCreate: false,
    slug: "hello",
    status: "published",
    formData: { title: "Hello" },
    openedValues: { title: "Hello" },
    touchedLocales: {},
    localeConfig: undefined,
    ...overrides,
  }
}

describe("createInitialFormData", () => {
  it.each([
    ["the branch default", { type: "text", default: "Hi" }, "Hi"],
    ["false for a boolean", { type: "boolean" }, false],
    ["an empty document for a richtext", { type: "richtext" }, { type: "doc", content: [{ type: "paragraph" }] }],
    ["null for a single relation", { type: "relation" }, null],
    ["an empty list for a multiple relation", { type: "relation", multiple: true }, []],
    ["an empty string for anything else", { type: "text" }, ""],
  ])("starts a field on %s", (_name, branch, expected) => {
    const initial = createInitialFormData([{ alias: "field", label: "Field", ...branch }])

    expect(initial).toEqual({ field: expected })
  })
})

describe("getInitialStatus", () => {
  it.each([
    ["the status it opens with", { status: "archived" }, true, "archived"],
    ["draft in the drafts", { status: "" }, true, "draft"],
    ["published elsewhere", undefined, false, "published"],
  ])("gives a new entry %s", (_name, defaults, isDraftContext, expected) => {
    const status = getInitialStatus(defaults, isDraftContext)

    expect(status).toBe(expected)
  })
})

describe("buildEntryPayload", () => {
  it("sends the envelope and the fields", () => {
    const payload = buildEntryPayload(formWith({}))

    expect(payload).toEqual({ slug: "hello", status: "published", title: "Hello" })
  })

  it("sends only the touched languages of a localized field", () => {
    const payload = buildEntryPayload(formWith({
      branches: [localizedTitle],
      formData: { title: { it: "Ciao", en: "Hello" } },
      touchedLocales: { title: ["en"] },
      localeConfig,
    }))

    expect(payload.title).toEqual({ en: "Hello" })
  })

  it("leaves an untouched localized field out", () => {
    const payload = buildEntryPayload(formWith({ branches: [localizedTitle], formData: { title: { it: "Ciao" } }, localeConfig }))

    expect(payload).not.toHaveProperty("title")
  })

  it.each([[false, false], [true, true]])("sends an untouched masked field only when creating (creating: %s)", (isCreate, isSent) => {
    const masked: Branch = { ...title, policies: { visibility: "masked" } }
    const values = { title: MASK_PLACEHOLDER }

    const payload = buildEntryPayload(formWith({ branches: [masked], isCreate, formData: values, openedValues: values }))

    expect(Object.hasOwn(payload, "title")).toBe(isSent)
  })
})

describe("buildDraftPayload", () => {
  it("sends the fields without the slug and the status a draft does not hold", () => {
    const payload = buildDraftPayload(formWith({}))

    expect(payload).toEqual({ title: "Hello" })
  })
})

describe("findInvalidJsonLabel", () => {
  it("names the json field that holds invalid JSON", () => {
    const label = findInvalidJsonLabel(formWith({ branches: [settings], formData: { settings: "{bad" } }))

    expect(label).toBe("Settings")
  })

  it("names the field and the language of a touched translation that holds invalid JSON", () => {
    const label = findInvalidJsonLabel(formWith({
      branches: [{ ...settings, localized: true }],
      formData: { settings: { it: "{}", en: "{bad" } },
      touchedLocales: { settings: ["en"] },
      localeConfig,
    }))

    expect(label).toBe("Settings (EN)")
  })

  it("returns null when every json field is valid", () => {
    const label = findInvalidJsonLabel(formWith({ branches: [settings], formData: { settings: "{}" }, localeConfig }))

    expect(label).toBeNull()
  })
})

describe("newEntrySlug", () => {
  it("builds the slug from the typed display name", () => {
    const slug = newEntrySlug(posts, { title: "Mario Rossi" }, undefined)

    expect(slug).toBe("mario-rossi")
  })

  it("builds it from the default language of a localized display name", () => {
    const seed = { ...posts, branches: posts.branches.map((branch) => (branch.alias === "title" ? localizedTitle : branch)) }

    const slug = newEntrySlug(seed, { title: { it: "Ciao mondo", en: "Hello world" } }, localeConfig)

    expect(slug).toBe("ciao-mondo")
  })
})
