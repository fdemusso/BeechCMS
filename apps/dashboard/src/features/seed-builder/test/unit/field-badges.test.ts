// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { TFunction } from "i18next"
import type { Branch } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import { fieldBadges } from "../../lib/field-badges"

const t = ((key: string) => key) as unknown as TFunction
const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
const cover = posts.branches.find((branch) => branch.alias === "cover")!

function localizedBadgeOf(branch: Branch) {
  return fieldBadges(branch, t).find((badge) => badge.id === "localized")
}

describe("fieldBadges", () => {
  it("gives a group with a localized sub-field the localized sub-fields badge", () => {
    const fields = cover.fields!.map((sub) => (sub.alias === "alt" ? { ...sub, localized: true } : sub))

    const badge = localizedBadgeOf({ ...cover, fields })

    expect(badge?.label).toBe("seedBuilder.branchEditor.localizedSubFields")
  })

  it("gives a group without a localized sub-field no localized badge", () => {
    const badge = localizedBadgeOf(cover)

    expect(badge).toBeUndefined()
  })

  it("gives a localized text field the Localized badge", () => {
    const badge = localizedBadgeOf({ id: "br_01", alias: "title", label: "Title", type: "text", localized: true })

    expect(badge?.label).toBe("seedBuilder.branchEditor.localized.label")
  })
})
