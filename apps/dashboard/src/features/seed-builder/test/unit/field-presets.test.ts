// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect } from "vitest"
import { validateSeedDefinitions } from "@beechcms/core"
import type { Branch, Seed } from "@beechcms/core"
import { FIELD_PRESET_IDS, buildFieldPreset, type FieldPresetId } from "@/features/seed-builder/lib/field-presets"
import en from "@/locales/en.json"
import itLocale from "@/locales/it.json"
import de from "@/locales/de.json"
import es from "@/locales/es.json"
import fr from "@/locales/fr.json"

const presetLabel = (key: string) => key

const build = (id: FieldPresetId, label = presetLabel) => buildFieldPreset(id, { alias: id, label: id }, label)

const allIds = (group: Branch) => [group.id, ...group.fields!.map((field) => field.id)]

const requiredAliases = (id: FieldPresetId) =>
  build(id).fields!.filter((field) => field.requiredOnCreate && field.requiredOnUpdate).map((field) => field.alias)

/** The server replaces client-only ids with real ones on save; mimic that to validate the definition. */
function seedWith(group: Branch): Seed {
  return {
    slug: "pages",
    label: "Pages",
    displayNameAlias: "name",
    branches: [
      { id: "br_1", alias: "name", label: "Name", type: "text" },
      { ...group, id: "br_2", fields: group.fields!.map((field, i) => ({ ...field, id: `br_2x${i + 1}` })) },
    ],
  }
}

describe.each(FIELD_PRESET_IDS)("buildFieldPreset(%s)", (id) => {
  it("builds a group that passes the core seed validation with no issue", () => {
    const group = build(id)

    const issues = validateSeedDefinitions([seedWith(group)])

    expect(issues).toEqual([])
  })

  it("gives the group and every sub-field a different client-only id, also across two builds", () => {
    const groups = [build(id), build(id)]

    const ids = groups.flatMap(allIds)

    expect(ids.every((value) => value.startsWith("br_new_"))).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("has a translated name, description, label and sub-field labels in all five languages", () => {
    const missing: string[] = []

    for (const [language, locale] of Object.entries({ en, it: itLocale, de, es, fr })) {
      const translate = (key: string) => {
        let node: unknown = locale.seedBuilder.presets
        for (const part of key.split(".")) node = (node as Record<string, unknown> | undefined)?.[part]
        if (typeof node !== "string" || !node) missing.push(`${language}: ${key}`)
        return String(node)
      }
      for (const key of ["title", `${id}.name`, `${id}.description`, `${id}.label`]) translate(key)
      build(id, translate)
    }

    expect(missing).toEqual([])
  })
})

describe("buildFieldPreset", () => {
  it("requires the image and its alt text, and leaves caption and credits optional", () => {
    const required = requiredAliases("image")

    expect(required).toEqual(["image", "alt"])
  })

  it("requires no sub-field of the SEO group", () => {
    const required = requiredAliases("seo")

    expect(required).toEqual([])
  })

  it("requires the label and the URL of the button", () => {
    const required = requiredAliases("cta")

    expect(required).toEqual(["label", "url"])
  })

  it("leaves every sub-field non-localized and every group optional", () => {
    const groups = FIELD_PRESET_IDS.map((id) => build(id))

    const localized = groups.flatMap((group) => group.fields!.filter((field) => field.localized))
    const constrained = groups.filter((group) => group.requiredOnCreate || group.requiredOnUpdate || group.policies)

    expect(localized).toEqual([])
    expect(constrained).toEqual([])
  })
})
