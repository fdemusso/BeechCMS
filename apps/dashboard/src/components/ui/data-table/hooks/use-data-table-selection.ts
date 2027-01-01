// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import type { Row, Table } from "@tanstack/react-table"
import {
  invertRows,
  selectionCommandFor,
  selectRange,
  selectRows,
  selectedRowIds,
  toggleRow,
} from "../selection-model"
import { CELL_CLICK_DELAY_MS } from "../types"

function focusRoot(el: Element) {
  el.closest<HTMLElement>("[data-datatable-root]")?.focus({ preventScroll: true })
}

const EDITABLE_SELECTOR = "input, textarea, select, [contenteditable='true']"
const INTERACTIVE_SELECTOR = "button, a, input, [role='button'], [role='checkbox'], [role='menuitem']"

/** Opens a row's context menu as a right click near the start of the row would. False when the row has none. */
function openRowContextMenu(root: HTMLElement, rowId: string): boolean {
  const cell = root.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(rowId)}"] [data-context-menu]`)
  if (!cell) return false
  const rect = cell.getBoundingClientRect()
  cell.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: rect.left + Math.min(24, rect.width / 2),
      clientY: rect.top + rect.height / 2,
    })
  )
  return true
}

export interface DataTableSelection {
  focusedRowId: string | null
  /** Capture-phase row click: handles shift/ctrl/cmd combos. Returns true if consumed. */
  handleRowClickCapture: (rowId: string, e: React.MouseEvent) => boolean
  /**
   * Bubble-phase plain row click: selects the row (like the arrow keys) after a short delay, so a double
   * click can cancel it with `cancelPendingRowClick` instead of being preceded by a selection re-render.
   */
  handleRowClick: (rowId: string, e: React.MouseEvent) => void
  /** Drops a plain row click that is still waiting out its delay (double click, modifier click, keyboard). */
  cancelPendingRowClick: () => void
  handleRowMouseDown: (e: React.MouseEvent) => void
  handleKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void
}

export interface DataTableSelectionOptions<TData> {
  enabled: boolean
  rowHeight: number
  /** Enter with exactly one row selected (same as a double click). */
  onRowActivate?: (row: TData) => void
  /** Delete/Backspace: every selected row id, other pages included. Omit to disable the shortcut. */
  onDeleteRows?: (rowIds: string[]) => void
}

/**
 * Standard list-selection shortcuts for DataTable:
 * - Click: select only that row (clicks on buttons, links and checkboxes are left alone)
 * - Shift+click: range from anchor (Ctrl/Cmd+Shift+click adds the range)
 * - Ctrl/Cmd+click: toggle one row
 * - Arrows: move focus + select; Shift+Arrows extend; Ctrl/Cmd+Arrows move focus only
 * - Enter: with exactly one row selected, acts like a double click on it (onRowActivate)
 * - Ctrl/Cmd+Space: toggle focused row; Ctrl/Cmd+A: select page; Ctrl/Cmd+Shift+A: deselect all
 * - Ctrl/Cmd+I: invert selection on the page; Home/End, PageUp/PageDown: move focus
 * - Ctrl/Cmd+Shift+Up/Down: extend selection to the first/last row of the page
 * - Alt+Left/Right: previous/next page; Delete/Backspace: onDeleteRows; Shift+F10 / ContextMenu key
 * - Esc: first clears the selection, second drops the focused row
 */
export function useDataTableSelection<TData>(
  table: Table<TData>,
  { enabled, rowHeight, onRowActivate, onDeleteRows }: DataTableSelectionOptions<TData>
): DataTableSelection {
  const anchorRef = React.useRef<string | null>(null)
  const pendingClickRef = React.useRef<number | null>(null)
  const cancelPendingRowClick = React.useCallback(() => {
    if (pendingClickRef.current !== null) window.clearTimeout(pendingClickRef.current)
    pendingClickRef.current = null
  }, [])
  React.useEffect(() => cancelPendingRowClick, [cancelPendingRowClick])
  // Esc clears the selection but must keep the focused row (second Esc drops it).
  const [keepFocusOnEmpty, setKeepFocusOnEmpty] = React.useState(false)
  const [focusedRowId, setFocusedRowId] = React.useState<string | null>(null)

  const selectionCount = Object.keys(table.getState().rowSelection).length
  const [prevSelectionCount, setPrevSelectionCount] = React.useState(selectionCount)
  if (selectionCount !== prevSelectionCount) {
    setPrevSelectionCount(selectionCount)
    // Nothing selected anymore (checkbox, Esc, bulk action): drop focus marker.
    if (selectionCount === 0) {
      if (keepFocusOnEmpty) setKeepFocusOnEmpty(false)
      else setFocusedRowId(null)
    }
  }
  React.useEffect(() => {
    // Nothing selected anymore: drop the range anchor.
    if (selectionCount === 0) anchorRef.current = null
  }, [selectionCount])

  const getLeafRows = React.useCallback(
    (): Row<TData>[] =>
      table.getRowModel().rows.filter((r) => !r.getIsGrouped() && r.getCanSelect()),
    [table]
  )

  // Anchor stays put while a range is extended, so it can be re-adjusted.
  const extendRangeTo = React.useCallback(
    (rows: Row<TData>[], toId: string, additive: boolean) => {
      const anchorId = (anchorRef.current ??= focusedRowId ?? toId)
      const rowIds = rows.map((r) => r.id)
      table.setRowSelection((old) => selectRange(additive ? old : {}, rowIds, anchorId, toId))
    },
    [focusedRowId, table]
  )

  const selectOnly = React.useCallback(
    (rowId: string) => {
      table.setRowSelection({ [rowId]: true })
      anchorRef.current = rowId
    },
    [table]
  )

  const toggleAndAnchor = React.useCallback(
    (rowId: string) => {
      table.setRowSelection((old) => toggleRow(old, rowId))
      anchorRef.current = rowId
    },
    [table]
  )

  const handleRowClickCapture = React.useCallback(
    (rowId: string, e: React.MouseEvent) => {
      if (!enabled) return false
      const toggle = e.metaKey || e.ctrlKey
      if (!e.shiftKey && !toggle) return false
      // A modifier click replaces a plain click that has not applied yet.
      cancelPendingRowClick()
      if ((e.target as HTMLElement).closest("a")) return false

      e.preventDefault()
      e.stopPropagation()
      focusRoot(e.currentTarget)
      const rows = getLeafRows()
      if (!rows.some((r) => r.id === rowId)) return false

      const selectedIds = Object.keys(table.getState().rowSelection)
      const isSoleSelected =
        selectedIds.length === 1 && selectedIds[0] === rowId && anchorRef.current === rowId
      if (e.shiftKey && isSoleSelected) {
        // Shift+click on the only selected row (the anchor) toggles it off.
        table.setRowSelection({})
      } else if (e.shiftKey) {
        extendRangeTo(rows, rowId, toggle)
      } else {
        toggleAndAnchor(rowId)
      }
      setFocusedRowId(rowId)
      return true
    },
    [enabled, cancelPendingRowClick, extendRangeTo, getLeafRows, table, toggleAndAnchor]
  )

  const handleRowClick = React.useCallback(
    (rowId: string, e: React.MouseEvent) => {
      if (!enabled) return
      focusRoot(e.currentTarget)
      // Interactive controls (checkbox, row actions, links) keep their own behaviour.
      if ((e.target as HTMLElement).closest(INTERACTIVE_SELECTOR)) {
        anchorRef.current = rowId
        setFocusedRowId(rowId)
        return
      }
      // Selecting re-renders the table. Waiting out the double-click window keeps that re-render from
      // landing between the two clicks of a double click, which cancels this call.
      cancelPendingRowClick()
      pendingClickRef.current = window.setTimeout(() => {
        pendingClickRef.current = null
        anchorRef.current = rowId
        setFocusedRowId(rowId)
        // Same as moving onto the row with the arrow keys: it becomes the only selected row.
        if (!getLeafRows().some((r) => r.id === rowId)) return
        table.setRowSelection({ [rowId]: true })
      }, CELL_CLICK_DELAY_MS)
    },
    [enabled, cancelPendingRowClick, getLeafRows, table]
  )

  // Stops the browser from starting a text selection on shift+click.
  const handleRowMouseDown = React.useCallback(
    (e: React.MouseEvent) => {
      if (enabled && e.shiftKey) e.preventDefault()
    },
    [enabled]
  )

  // Scroll the focused row into view when moving with the keyboard.
  React.useEffect(() => {
    if (!focusedRowId) return
    document
      .querySelector(`[data-row-id="${CSS.escape(focusedRowId)}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [focusedRowId])

  const handleKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (!enabled) return
      cancelPendingRowClick()
      const target = e.target as HTMLElement
      // Portals (menus, dialogs) bubble React events through the table: ignore them.
      if (!e.currentTarget.contains(target)) return
      if (target.closest(EDITABLE_SELECTOR)) return

      const rows = getLeafRows()
      if (rows.length === 0) return
      const additive = e.metaKey || e.ctrlKey
      const command = selectionCommandFor(
        { key: e.key, mod: additive, shift: e.shiftKey, alt: e.altKey },
        {
          focusedIndex: focusedRowId ? rows.findIndex((r) => r.id === focusedRowId) : -1,
          rowCount: rows.length,
          pageStep: Math.max(1, Math.floor(e.currentTarget.clientHeight / Math.max(rowHeight, 1)) - 1),
        }
      )
      if (!command) return

      /** Applies the command. False when it has nothing to act on, and the browser keeps the key. */
      const apply = (): boolean => {
        const selectedIds = selectedRowIds(table.getState().rowSelection)
        switch (command.type) {
          case "focus":
            setFocusedRowId(rows[command.index].id)
            return true
          case "select":
            setFocusedRowId(rows[command.index].id)
            selectOnly(rows[command.index].id)
            return true
          case "extend":
            setFocusedRowId(rows[command.index].id)
            extendRangeTo(rows, rows[command.index].id, command.additive)
            return true
          case "toggle":
            toggleAndAnchor(rows[command.index].id)
            return true
          case "select-page":
            table.setRowSelection((old) => selectRows(old, rows.map((r) => r.id)))
            return true
          case "invert-page":
            table.setRowSelection((old) => invertRows(old, rows.map((r) => r.id)))
            return true
          case "clear":
            table.setRowSelection({})
            return true
          case "activate": {
            // Native buttons/links handle Enter themselves.
            if (!onRowActivate || target.closest("button, a, [role='button'], [role='checkbox']")) return false
            const row = selectedIds.length === 1 ? table.getCoreRowModel().rowsById[selectedIds[0]] : undefined
            if (!row) return false
            onRowActivate(row.original)
            return true
          }
          case "turn-page":
            if (table.getState().grouping.length > 0) return false
            if (!(command.forward ? table.getCanNextPage() : table.getCanPreviousPage())) return false
            if (command.forward) table.nextPage()
            else table.previousPage()
            return true
          case "delete":
            // From the selection state, not the row model: with server pagination the model only
            // holds the current page.
            if (!onDeleteRows || selectedIds.length === 0) return false
            onDeleteRows(selectedIds)
            return true
          case "context-menu": {
            const rowId = focusedRowId ?? selectedIds[0]
            return rowId !== undefined && openRowContextMenu(e.currentTarget, rowId)
          }
          case "escape":
            if (Object.keys(table.getState().rowSelection).length > 0) {
              setKeepFocusOnEmpty(true)
              table.setRowSelection({})
              return true
            }
            if (!focusedRowId) return false
            setFocusedRowId(null)
            return true
        }
      }
      if (apply()) e.preventDefault()
    },
    [enabled, cancelPendingRowClick, extendRangeTo, focusedRowId, getLeafRows, onDeleteRows, onRowActivate, rowHeight, selectOnly, table, toggleAndAnchor]
  )

  return { focusedRowId, handleRowClickCapture, handleRowClick, cancelPendingRowClick, handleRowMouseDown, handleKeyDown }
}
