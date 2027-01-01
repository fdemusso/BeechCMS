// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { readFieldDisplayText } from "@/features/entry-editor/lib/field-display-text"

function field(html: string): HTMLElement {
  const container = document.createElement("div")
  container.innerHTML = html
  return container
}

describe("readFieldDisplayText", () => {
  it.each([
    ["the value of an input", '<label>Name</label><input value=" Oak ">', "Oak"],
    ["the chosen option, not its value", '<select><option value="a">Ash</option><option value="o" selected>Oak</option></select>', "Oak"],
    ["the text beside a checkbox", '<input type="checkbox" value="on"> Evergreen', "Evergreen"],
    ["the rendered text, past a hidden input", '<input type="hidden" value="id-1"><p>Oak</p>', "Oak"],
  ])("reads %s", (_case, html, expected) => {
    const text = readFieldDisplayText(field(html))

    expect(text).toBe(expected)
  })
})
