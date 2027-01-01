// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { useKanbanBoard, type DragSnapshot, type KanbanBoardAction } from "../../utils/use-kanban-board"

const snapshot: DragSnapshot = { entryId: "e1", sourceColValue: "todo", sourcePosition: "a1", sourceAxisValue: "todo" }
const move = { destColValue: "done", position: "a2", axisValue: "done" }

describe("useKanbanBoard", () => {
  function draggedBoard() {
    const { result } = renderHook(() => useKanbanBoard())
    act(() => result.current.dispatch({ type: "DRAG_START", snapshot }))
    act(() => result.current.dispatch({ type: "DRAG_OPTIMISTIC", entryId: "e1", ...move }))
    return result
  }

  it("a moved card is pending at its destination and keeps its origin", () => {
    const result = draggedBoard()

    const pending = result.current.getPendingEntry("e1")

    expect(pending).toEqual(move)
    expect(result.current.isPending("e1")).toBe(true)
    expect(result.current.getSnapshot("e1")).toEqual(snapshot)
  })

  it.each(["DRAG_COMMIT", "DRAG_ROLLBACK", "DRAG_REMOVE", "DRAG_CLEAR"] as const)("%s forgets the move of that card only", (type) => {
    const result = draggedBoard()
    act(() => result.current.dispatch({ type: "DRAG_OPTIMISTIC", entryId: "e2", ...move }))

    act(() => result.current.dispatch({ type, entryId: "e1" } as KanbanBoardAction))

    expect([...result.current.state.pending.keys()]).toEqual(["e2"])
    expect(result.current.state.snapshots.size).toBe(0)
  })
})
