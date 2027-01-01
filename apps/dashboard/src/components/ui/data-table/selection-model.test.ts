// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import {
  invertRows,
  selectionCommandFor,
  selectRange,
  type SelectionCommand,
  type SelectionKey,
  type SelectionView,
} from "./selection-model"

describe("invertRows", () => {
  it("drops unselected rows from the state, so that its size is the count", () => {
    const next = invertRows({ a: true, other: true }, ["a", "b"])

    expect(next).toEqual({ b: true, other: true })
  })
})

describe("selectRange", () => {
  const rowIds = ["a", "b", "c", "d"]

  it.each([
    ["downwards", "b", "d", ["b", "c", "d"]],
    ["upwards", "c", "a", ["a", "b", "c"]],
    ["from an anchor on another page", "elsewhere", "c", ["c"]],
  ])("selects the rows %s, both ends included", (_name, anchorId, toId, expected) => {
    const next = selectRange({}, rowIds, anchorId, toId)

    expect(Object.keys(next)).toEqual(expected)
  })

  it("keeps the rows that were already selected", () => {
    const next = selectRange({ other: true }, rowIds, "a", "b")

    expect(next).toEqual({ other: true, a: true, b: true })
  })
})

describe("selectionCommandFor", () => {
  const view: SelectionView = { focusedIndex: 2, rowCount: 10, pageStep: 4 }
  const unfocused: SelectionView = { ...view, focusedIndex: -1 }

  function press(key: string, modifiers: Partial<SelectionKey> = {}): SelectionKey {
    return { key, mod: false, shift: false, alt: false, ...modifiers }
  }

  it.each<[string, SelectionKey, SelectionView, SelectionCommand | null]>([
    ["ArrowDown selects the next row", press("ArrowDown"), view, { type: "select", index: 3 }],
    ["ArrowDown without focus selects the first row", press("ArrowDown"), unfocused, { type: "select", index: 0 }],
    ["ArrowUp without focus selects the last row", press("ArrowUp"), unfocused, { type: "select", index: 9 }],
    ["PageUp stops at the first row", press("PageUp"), view, { type: "select", index: 0 }],
    ["PageDown without focus moves one page from the top", press("PageDown"), unfocused, { type: "select", index: 3 }],
    ["End with Ctrl only moves the focus", press("End", { mod: true }), view, { type: "focus", index: 9 }],
    ["Shift+ArrowDown replaces the selection with the range", press("ArrowDown", { shift: true }), view, { type: "extend", index: 3, additive: false }],
    ["Ctrl+Shift+End adds the range", press("End", { mod: true, shift: true }), view, { type: "extend", index: 9, additive: true }],
    ["Ctrl+Shift+ArrowUp extends to the first row", press("ArrowUp", { mod: true, shift: true }), view, { type: "extend", index: 0, additive: false }],
    ["Ctrl+Space toggles the focused row", press(" ", { mod: true }), view, { type: "toggle", index: 2 }],
    ["Ctrl+Space without focus is left alone", press(" ", { mod: true }), unfocused, null],
    ["Ctrl+A selects the page", press("a", { mod: true }), view, { type: "select-page" }],
    ["Ctrl+Shift+A clears the selection", press("A", { mod: true, shift: true }), view, { type: "clear" }],
    ["a letter alone is left alone", press("a"), view, null],
    ["Alt+ArrowRight turns the page", press("ArrowRight", { alt: true }), view, { type: "turn-page", forward: true }],
    ["ArrowRight alone is left alone", press("ArrowRight"), view, null],
    ["Ctrl+Backspace does not delete", press("Backspace", { mod: true }), view, null],
    ["Shift+F10 opens the context menu", press("F10", { shift: true }), view, { type: "context-menu" }],
    ["F10 alone is left alone", press("F10"), view, null],
  ])("%s", (_name, pressed, currentView, expected) => {
    const command = selectionCommandFor(pressed, currentView)

    expect(command).toEqual(expected)
  })
})
