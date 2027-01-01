// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { userInitials } from "../../lib/user-initials"

describe("userInitials", () => {
  it.each([
    ["the first two letters of the name", "mario rossi", "x@example.com", "MA"],
    ["the email when there is no name", "", "editor@example.com", "ED"],
    ["the email when the name is one letter", "M", "editor@example.com", "ED"],
    ["a placeholder when both are missing", "", "", "??"],
  ])("gives %s", (_case, name, email, expected) => {
    const initials = userInitials(name, email)

    expect(initials).toBe(expected)
  })
})
