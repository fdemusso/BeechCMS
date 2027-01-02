// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { userInitials } from "./user-initials"

describe("userInitials", () => {
  it.each([
    ["first and last name", "mario", " rossi", "MR"],
    ["the only name given", "mario", null, "M"],
    ["the last name alone", null, "rossi", "R"],
    ["the email without a name", null, undefined, "ED"],
    ["the email when the names are blank", " ", "", "ED"],
  ])("uses %s", (_case, name, surname, expected) => {
    const initials = userInitials(name, surname, "editor@example.com")

    expect(initials).toBe(expected)
  })

  it("is a placeholder when nothing is known", () => {
    const initials = userInitials(null, null, "")

    expect(initials).toBe("??")
  })
})
