// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { RowSelectionState } from "@tanstack/react-table"

export function selectedRowIds(selection: RowSelectionState): string[] {
  return Object.keys(selection).filter((id) => selection[id])
}

/** Adds rows to the selection. Rows of other pages stay selected. */
export function selectRows(selection: RowSelectionState, rowIds: string[]): RowSelectionState {
  return { ...selection, ...Object.fromEntries(rowIds.map((id) => [id, true])) }
}

/** Flips each row, keeping unselected rows out of the state rather than `false` in it: its size is the count. */
export function invertRows(selection: RowSelectionState, rowIds: string[]): RowSelectionState {
  const next = { ...selection }
  for (const id of rowIds) {
    if (next[id]) delete next[id]
    else next[id] = true
  }
  return next
}

export function toggleRow(selection: RowSelectionState, rowId: string): RowSelectionState {
  return invertRows(selection, [rowId])
}

/**
 * Adds to `base` every row between two rows, both included, in either direction. An anchor that is not
 * among `rowIds` (it was on another page) leaves `toId` alone as the range.
 */
export function selectRange(
  base: RowSelectionState,
  rowIds: string[],
  anchorId: string,
  toId: string
): RowSelectionState {
  const to = rowIds.indexOf(toId)
  const anchor = rowIds.indexOf(anchorId)
  const from = anchor < 0 ? to : anchor
  return selectRows(base, rowIds.slice(Math.min(from, to), Math.max(from, to) + 1))
}

export interface SelectionKey {
  key: string
  /** Ctrl or Cmd. */
  mod: boolean
  shift: boolean
  alt: boolean
}

export interface SelectionView {
  /** Index of the focused row on the page, -1 when there is none. */
  focusedIndex: number
  rowCount: number
  /** Rows that PageUp and PageDown move by. */
  pageStep: number
}

/** What a key asks the table to do. `index` is a row of the page. */
export type SelectionCommand =
  | { type: "focus" | "select" | "toggle"; index: number }
  | { type: "extend"; index: number; additive: boolean }
  | { type: "turn-page"; forward: boolean }
  | { type: "activate" | "delete" | "context-menu" | "escape" | "clear" | "select-page" | "invert-page" }

/** The row a movement key goes to, before it is limited to the page. Null for any other key. */
function movementTarget(key: string, { focusedIndex, rowCount, pageStep }: SelectionView): number | null {
  const hasFocus = focusedIndex >= 0
  switch (key) {
    case "ArrowDown":
      return hasFocus ? focusedIndex + 1 : 0
    case "ArrowUp":
      return hasFocus ? focusedIndex - 1 : rowCount - 1
    case "PageDown":
      return hasFocus ? focusedIndex + pageStep : pageStep - 1
    case "PageUp":
      return hasFocus ? focusedIndex - pageStep : 0
    case "Home":
      return 0
    case "End":
      return rowCount - 1
    default:
      return null
  }
}

function movementCommand({ key, mod, shift }: SelectionKey, view: SelectionView): SelectionCommand | null {
  const lastIndex = view.rowCount - 1
  if (mod && shift && (key === "ArrowUp" || key === "ArrowDown")) {
    return { type: "extend", index: key === "ArrowUp" ? 0 : lastIndex, additive: false }
  }
  const target = movementTarget(key, view)
  if (target === null) return null
  const index = Math.max(0, Math.min(lastIndex, target))
  if (shift) return { type: "extend", index, additive: mod }
  return { type: mod ? "focus" : "select", index }
}

/** Maps a key press to its command, or null when the table leaves the key alone. `view.rowCount` is at least 1. */
export function selectionCommandFor(pressed: SelectionKey, view: SelectionView): SelectionCommand | null {
  const movement = movementCommand(pressed, view)
  if (movement) return movement

  const { key, mod, shift, alt } = pressed
  switch (key) {
    case "Enter":
      return { type: "activate" }
    case "Escape":
      return { type: "escape" }
    case "ArrowLeft":
    case "ArrowRight":
      return alt ? { type: "turn-page", forward: key === "ArrowRight" } : null
    case "Delete":
    case "Backspace":
      return mod || alt ? null : { type: "delete" }
    case "ContextMenu":
      return { type: "context-menu" }
    case "F10":
      return shift ? { type: "context-menu" } : null
    case " ":
      return mod && view.focusedIndex >= 0 ? { type: "toggle", index: view.focusedIndex } : null
    case "a":
    case "A":
      if (!mod) return null
      return { type: shift ? "clear" : "select-page" }
    case "i":
    case "I":
      return mod ? { type: "invert-page" } : null
    default:
      return null
  }
}
