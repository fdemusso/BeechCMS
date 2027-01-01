// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { jsonEditorText } from "./json-editor-text"

describe("jsonEditorText", () => {
  it.each([
    ["text that is not valid JSON as it is", "{ broken", "{ broken"],
    ["nothing for a missing value", null, ""],
    ["an object as indented JSON", { a: 1 }, '{\n  "a": 1\n}'],
    ["false as JSON", false, "false"],
  ])("shows %s", (_case, value, expected) => {
    const text = jsonEditorText(value)

    expect(text).toBe(expected)
  })
})
