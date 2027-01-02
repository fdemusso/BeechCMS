// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Branch } from "@beechcms/core"
import { asOperation, blockedReasons } from "./field-operations"

const key = (name: string) => name
const text = { id: "1", alias: "body", label: "Body", type: "text" } as Branch

describe("blockedReasons", () => {
  it("blocks nothing on a plain field", () => {
    const reasons = blockedReasons(text, "title", key)

    expect(reasons).toEqual({})
  })

  it("keeps the display name from being dropped", () => {
    const reasons = blockedReasons(text, "body", key)

    expect(reasons).toEqual({ drop: "seedBuilder.dangerZone.blocked.displayName" })
  })

  it.each([
    ["a repeater", { type: "repeater" }, "repeater"],
    ["a group", { type: "group" }, "group"],
    ["a multiple relation", { type: "relation", multiple: true }, "multiRelation"],
    ["a localized field", { localized: true }, "localized"],
  ])("keeps %s from changing type", (_case, change, reason) => {
    const reasons = blockedReasons({ ...text, ...change } as Branch, "title", key)

    expect(reasons).toEqual({ retype: `seedBuilder.dangerZone.blocked.${reason}` })
  })

  it("lets a single relation change type", () => {
    const reasons = blockedReasons({ ...text, type: "relation" } as Branch, "title", key)

    expect(reasons).toEqual({})
  })
})

describe("asOperation", () => {
  it.each([["drop", "drop"], ["gone", "rename"]])("reads %s as %s", (stored, expected) => {
    const operation = asOperation(stored)

    expect(operation).toBe(expected)
  })
})
