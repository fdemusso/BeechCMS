// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import type { Branch } from "@beechcms/core"

vi.mock("@/features/settings", () => ({ useSettingsDialog: () => ({ openSettings: vi.fn() }) }))

import { TooltipProvider } from "@/components/ui/tooltip"
import { FieldsStep } from "@/features/seed-builder/components/FieldsStep"

const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!

const changed = vi.fn<(branches: Branch[]) => void>()

/** Holds the field list the way the seed builder form does. */
function Harness({ initial, canUseTemplates }: { initial: Branch[]; canUseTemplates: boolean }) {
  const [branches, setBranches] = React.useState(initial)
  const update = (next: Branch[]) => {
    setBranches(next)
    changed(next)
  }
  return (
    <TooltipProvider>
      <FieldsStep
        branches={branches}
        onChange={update}
        activeSeedsForRelation={[]}
        aliasContext={{ slug: "posts" }}
        tableEmpty
        canUseTemplates={canUseTemplates}
        onApplyTemplate={(template) => update(template.branches)}
      />
    </TooltipProvider>
  )
}

const latestBranches = () => changed.mock.lastCall![0]

async function addImageGroup() {
  await userEvent.click(screen.getByRole("button", { name: "Ready-made groups" }))
  await userEvent.click(await screen.findByRole("menuitem", { name: /Image with alt text/ }))
}

describe("FieldsStep ready-made groups", () => {
  beforeEach(() => vi.clearAllMocks())

  it("adds the image group with its default label and the main_image alias, and selects it", async () => {
    render(<Harness initial={[]} canUseTemplates />)

    await addImageGroup()

    expect(latestBranches()).toMatchObject([{ alias: "main_image", label: "Main image", type: "group" }])
    expect(screen.getByRole("button", { name: /^Main image/ })).toHaveAttribute("aria-current", "true")
  })

  it("uses the typed name as label and alias of the group, and clears the name", async () => {
    render(<Harness initial={[]} canUseTemplates />)
    const nameInput = screen.getByPlaceholderText("Field name, then Enter")
    await userEvent.type(nameInput, "Hero picture")

    await addImageGroup()

    expect(latestBranches()).toMatchObject([{ alias: "hero_picture", label: "Hero picture", type: "group" }])
    expect(nameInput).toHaveValue("")
  })

  it("adds a second image group as main_image_2", async () => {
    render(<Harness initial={[]} canUseTemplates />)
    await addImageGroup()

    await addImageGroup()

    expect(latestBranches().map((branch) => branch.alias)).toEqual(["main_image", "main_image_2"])
  })

  it("offers the ready-made groups when editing a content type that has fields", async () => {
    render(<Harness initial={[...posts.branches]} canUseTemplates={false} />)

    await userEvent.click(screen.getByRole("button", { name: "Ready-made groups" }))

    const items = await screen.findAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Image with alt text"),
      expect.stringContaining("SEO"),
      expect.stringContaining("Button"),
    ])
  })

  it("applies the article template with cover as a group of four sub-fields", async () => {
    render(<Harness initial={[]} canUseTemplates />)

    await userEvent.click(screen.getByRole("button", { name: "Article" }))

    const cover = latestBranches().find((branch) => branch.alias === "cover")!
    expect(cover.type).toBe("group")
    expect(cover.fields!.map((field) => [field.alias, field.label])).toEqual([
      ["image", "Image"],
      ["alt", "Alt text"],
      ["caption", "Caption"],
      ["credits", "Credits"],
    ])
  })
})
