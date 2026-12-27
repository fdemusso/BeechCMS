// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { DASHBOARD_ICON_NAMES, WIDGET_ICON_NAMES } from "@beechcms/core"
import { resolveIcon } from "@/lib/icon-registry"
import { resolveWidgetIcon } from "./widget-icon"

describe("resolveWidgetIcon", () => {
  it("draws every shared name with the same icon as content types and roles", () => {
    const different = DASHBOARD_ICON_NAMES.filter(name => resolveWidgetIcon(name) !== resolveIcon(name))

    expect(different).toEqual([])
  })

  it("resolves every listed widget name to its own icon, never the Folder fallback", () => {
    const folder = resolveIcon("Folder")
    const unresolved = WIDGET_ICON_NAMES.filter(name => name !== "Folder" && resolveWidgetIcon(name) === folder)

    expect(unresolved).toEqual([])
  })

  it("falls back to the Folder icon for an unknown, missing or inherited name", () => {
    const icons = ["Nope", undefined, "constructor"].map(resolveWidgetIcon)

    expect(icons).toEqual([resolveIcon("Folder"), resolveIcon("Folder"), resolveIcon("Folder")])
  })
})
