// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { screen } from "@testing-library/react"
import { renderWithFields } from "@/test/render-with-fields"
import { generateDefaultLayout, type Branch } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import { TabSections } from "../../renderer/layout-elements"

const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
const layout = generateDefaultLayout(posts)
// Only the group is mapped: the renderer skips unmapped fields, so unrelated editors (richtext) need no providers.
const branchById = Object.fromEntries(posts.branches.filter((branch: Branch) => branch.alias === "cover").map((branch: Branch) => [branch.id, branch]))

/** The field row that holds `label`: label, editor and error line. */
function rowOf(label: string): HTMLElement {
  return screen.getByText(label).closest<HTMLElement>("div.space-y-2")!
}

function renderTab(fieldErrors: Record<string, string>) {
  return renderWithFields(
    <TabSections tab={layout.tabs[0]} branchById={branchById} formData={{}} fieldErrors={fieldErrors} onChange={vi.fn()} />,
  )
}

describe("TabSections", () => {
  it("shows a cover.alt error inside the group block under Alt text, not on the Cover field", () => {
    renderTab({ "cover.alt": "Alt is required" })

    expect(rowOf("Alt text")).toHaveTextContent("Alt is required")
    expect(rowOf("Image")).not.toHaveTextContent("Alt is required")
    expect(rowOf("Cover").querySelector(":scope > p.text-status-danger-foreground")).toBeNull()
  })

  it("shows a missing-group error under the Cover label", () => {
    renderTab({ cover: "Cover is required" })

    expect(rowOf("Cover").querySelector(":scope > p.text-status-danger-foreground")).toHaveTextContent("Cover is required")
    expect(rowOf("Alt text")).not.toHaveTextContent("Cover is required")
  })

  it("shows the active-language alt inside the Cover group when localization is given", () => {
    const cover = posts.branches.find((branch: Branch) => branch.alias === "cover")!
    const localizedCover: Branch = {
      ...cover, fields: cover.fields!.map((sub) => (sub.alias === "alt" ? { ...sub, localized: true } : sub)),
    }
    const localization = {
      config: { locales: ["it", "en"], defaultLocale: "it" },
      activeLocale: "en",
      fields: {},
      onCopyFromDefault: vi.fn(),
    }

    renderWithFields(
      <TabSections
        tab={layout.tabs[0]}
        branchById={{ [cover.id]: localizedCover }}
        formData={{ cover: { alt: { it: "Albero", en: "Tree" } } }}
        fieldErrors={{}}
        onChange={vi.fn()}
        localization={localization}
      />,
    )

    expect(rowOf("Alt text").querySelector("input")).toHaveValue("Tree")
  })
})
