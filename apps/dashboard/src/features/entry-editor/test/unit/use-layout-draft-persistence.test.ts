// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from "vitest"
import { renderHook } from "@testing-library/react"
import { defineSeed, generateDefaultLayout } from "@beechcms/core"
import { loadLayoutDraft } from "@/features/entry-editor/builder/layout-draft-storage"
import { useLayoutDraftPersistence } from "@/features/entry-editor/builder/use-layout-draft-persistence"

const seed = defineSeed({
  slug: "trees",
  label: "Tree",
  labelPlural: "Trees",
  displayNameAlias: "name",
  branches: [{ id: "br_01", alias: "name", label: "Name", type: "text" }],
})
const layout = generateDefaultLayout(seed)
const changed = { seed, draft: layout, saved: layout, isDirty: true, isDragging: false }

const leavePage = () => window.dispatchEvent(new Event("pagehide"))

beforeEach(() => sessionStorage.clear())

describe("useLayoutDraftPersistence", () => {
  it("keeps unsaved changes when the page goes away", () => {
    renderHook(() => useLayoutDraftPersistence(changed))

    leavePage()

    expect(loadLayoutDraft(seed).status).toBe("ready")
  })

  it.each([
    ["there are no changes", { ...changed, isDirty: false }],
    ["a drag is in flight", { ...changed, isDragging: true }],
  ])("keeps nothing when %s", (_case, args) => {
    renderHook(() => useLayoutDraftPersistence(args))

    leavePage()

    expect(loadLayoutDraft(seed).status).not.toBe("ready")
  })

  it("drops the draft when the builder is left on purpose", () => {
    const { unmount } = renderHook(() => useLayoutDraftPersistence(changed))
    leavePage()

    unmount()

    expect(loadLayoutDraft(seed).status).not.toBe("ready")
  })
})
