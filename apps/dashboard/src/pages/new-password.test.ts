// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { newPasswordProblem } from "./new-password"

describe("newPasswordProblem", () => {
  it.each([
    ["two different passwords", "a-valid-password", "another-password", "mismatch"],
    ["seven characters", "a".repeat(7), "a".repeat(7), "tooShort"],
    ["eight characters", "a".repeat(8), "a".repeat(8), null],
    ["128 characters", "a".repeat(128), "a".repeat(128), null],
    ["129 characters", "a".repeat(129), "a".repeat(129), "tooLong"],
  ])("%s", (_case, password, confirm, expected) => {
    const problem = newPasswordProblem(password, confirm)

    expect(problem).toBe(expected)
  })
})
