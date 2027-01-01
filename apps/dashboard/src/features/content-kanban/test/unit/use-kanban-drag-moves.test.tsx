// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * A card drag from start to end, with the real board reducer and a real query cache: what is sent to
 * the server, what the cached columns hold afterwards and what is rolled back.
 */

import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { DragCancelEvent, DragEndEvent, DragMoveEvent, DragStartEvent } from "@dnd-kit/core"
import { toast } from "sonner"
import { kanbanColumnFilter, type Branch } from "@beechcms/core"
import { moveKanbanCard, type ContentListWithMeta } from "@/lib/content-api"
import { ApiError } from "@/lib/http/api-error"
import { KANBAN_SETTLE_MS } from "../../constants"
import { useKanbanBoard } from "../../utils/use-kanban-board"
import { useKanbanDrag } from "../../utils/use-kanban-drag"

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }))
vi.mock("@/lib/content-api", () => ({ moveKanbanCard: vi.fn() }))

const axis: Branch = {
  id: "br_11",
  alias: "status_axis",
  label: "Status",
  type: "tags",
  multiple: false,
  options: [{ value: "todo", color: "#64748b" }, { value: "done", color: "#64748b" }],
}
const requiredAxis: Branch = { ...axis, requiredOnUpdate: true }

type Card = [id: string, position: string | null]

interface BoardOptions {
  axisBranch?: Branch
  canEdit?: boolean
  activeSort?: boolean
}

describe("useKanbanDrag", () => {
  let client: QueryClient

  const keyOf = (colValue: string | null, axisBranch: Branch = axis) =>
    ["kanban", "articles", axisBranch.id, colValue, [kanbanColumnFilter(axisBranch, colValue)], "", null]

  function cacheColumn(colValue: string | null, cards: Card[], axisBranch: Branch = axis) {
    client.setQueryData(keyOf(colValue, axisBranch), {
      pageParams: [0],
      pages: [{
        items: cards.map(([id, position]) => ({ id, slug: null, status: "published", data: {}, created_at: null, updated_at: null, position })),
        total: cards.length,
        page: 0,
        limit: 20,
        relations: {},
        relationAvatars: {},
      } satisfies ContentListWithMeta],
    })
  }

  function column(colValue: string | null) {
    const page = client.getQueryData<{ pages: ContentListWithMeta[] }>(keyOf(colValue))!.pages[0]
    return { total: page.total, ids: page.items.map((item) => item.id) }
  }

  function renderBoard({ axisBranch = axis, canEdit = true, activeSort = false }: BoardOptions = {}) {
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    return renderHook(() => {
      const board = useKanbanBoard()
      const drag = useKanbanDrag({
        seedSlug: "articles",
        axisBranchId: axisBranch.id,
        axisBranch,
        canEdit,
        activeSort,
        activeFilters: [],
        search: "",
        sort: null,
        dispatch: board.dispatch,
      })
      return { board, drag }
    }, { wrapper })
  }

  type Board = ReturnType<typeof renderBoard>["result"]

  const over = (id: string, colValue?: string | null) => ({ id, data: { current: colValue === undefined ? undefined : { colValue } } })

  function start(board: Board, entryId: string, colValue: string | null) {
    act(() => board.current.drag.onDragStart({ active: { id: entryId, data: { current: { colValue } } } } as unknown as DragStartEvent))
  }

  function hover(board: Board, target: ReturnType<typeof over> | null) {
    act(() => board.current.drag.onDragMove({ over: target } as unknown as DragMoveEvent))
  }

  async function drop(board: Board, target: ReturnType<typeof over> | null) {
    await act(async () => {
      await board.current.drag.onDragEnd({ over: target } as unknown as DragEndEvent)
    })
  }

  const sentBody = () => vi.mocked(moveKanbanCard).mock.calls[0][2]
  const preview = (board: Board, entryId: string) => board.current.board.state.pending.get(entryId)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(moveKanbanCard).mockResolvedValue(undefined as never)
    client = new QueryClient()
    cacheColumn("todo", [["e1", "a1"], ["e2", "a2"], ["e3", "a3"]])
    cacheColumn("done", [["d1", "a1"], ["d2", "a2"]])
  })

  describe("onDragStart", () => {
    it("records where the card came from", () => {
      const { result } = renderBoard()

      start(result, "e2", "todo")

      expect(result.current.board.state.snapshots.get("e2")).toEqual({ entryId: "e2", sourceColValue: "todo", sourcePosition: "a2", sourceAxisValue: "todo" })
      expect(result.current.drag.getActiveId()).toBe("e2")
    })

    it("a read-only board records nothing", () => {
      const { result } = renderBoard({ canEdit: false })

      start(result, "e2", "todo")

      expect(result.current.board.state.snapshots.size).toBe(0)
      expect(result.current.drag.getActiveId()).toBeNull()
    })
  })

  describe("onDragEnd", () => {
    it("a drop on another column background appends the card there and moves it in the cache", async () => {
      const { result } = renderBoard()
      start(result, "e2", "todo")

      await drop(result, over("col:done"))

      expect(moveKanbanCard).toHaveBeenCalledWith("articles", "e2", { axisBranchId: "br_11", position: expect.any(String), axis: { value: "done" } })
      expect(sentBody().position > "a2").toBe(true)
      expect(column("todo")).toEqual({ total: 2, ids: ["e1", "e3"] })
      expect(column("done")).toEqual({ total: 3, ids: ["e2", "d1", "d2"] })
      expect(result.current.board.state.pending.size).toBe(0)
    })

    it("a drop on a card of another column places the card right before it", async () => {
      const { result } = renderBoard()
      start(result, "e2", "todo")

      await drop(result, over("d2", "done"))

      expect(sentBody().position > "a1" && sentBody().position < "a2").toBe(true)
    })

    it.each([
      ["downwards places it after the card it is dropped on", "e1", "e2", "a2", "a3"],
      ["upwards places it before the card it is dropped on", "e3", "e2", "a1", "a2"],
    ])("a reorder %s and sends no axis value", async (_name, entryId, target, lower, upper) => {
      const { result } = renderBoard()
      start(result, entryId, "todo")

      await drop(result, over(target, "todo"))

      expect(sentBody()).toEqual({ axisBranchId: "br_11", position: expect.any(String) })
      expect(sentBody().position > lower && sentBody().position < upper).toBe(true)
      expect(column("todo").total).toBe(3)
    })

    it("a drop on the null column of an optional axis empties the field", async () => {
      cacheColumn(null, [])
      const { result } = renderBoard()
      start(result, "e1", "todo")

      await drop(result, over("col:__null__"))

      expect(sentBody()).toMatchObject({ axis: { value: null } })
      expect(column(null)).toEqual({ total: 1, ids: ["e1"] })
    })

    it("two cards sharing a position do not stop a drop between them", async () => {
      cacheColumn("done", [["d1", "a1"], ["d2", "a1"]])
      const { result } = renderBoard()
      start(result, "e1", "todo")

      await drop(result, over("d2", "done"))

      expect(sentBody().position > "a1").toBe(true)
      expect(column("done").ids).toContain("e1")
    })

    it.each([
      ["outside every column", {}, null],
      ["on its own column while a sort is active", { activeSort: true }, over("e3", "todo")],
      ["on the null column of a required axis", { axisBranch: requiredAxis }, over("col:__null__")],
    ])("a drop %s sends nothing and rolls the card back", async (_name, options, target) => {
      const { result } = renderBoard(options)
      start(result, "e1", "todo")

      await drop(result, target)

      expect(moveKanbanCard).not.toHaveBeenCalled()
      expect(result.current.board.state.pending.size).toBe(0)
      expect(result.current.board.state.snapshots.size).toBe(0)
    })

    it("a drop without a started drag does nothing", async () => {
      const { result } = renderBoard()

      await drop(result, over("col:done"))

      expect(moveKanbanCard).not.toHaveBeenCalled()
    })

    it("a refused move rolls the card back and leaves both columns as they were", async () => {
      vi.mocked(moveKanbanCard).mockRejectedValue(new ApiError(500, null))
      const { result } = renderBoard()
      start(result, "e2", "todo")

      await drop(result, over("col:done"))

      expect(result.current.board.state.pending.size).toBe(0)
      expect(column("todo")).toEqual({ total: 3, ids: ["e1", "e2", "e3"] })
      expect(column("done")).toEqual({ total: 2, ids: ["d1", "d2"] })
      expect(toast.error).toHaveBeenCalledTimes(1)
    })

    it("a move of an entry that no longer exists removes its card", async () => {
      vi.mocked(moveKanbanCard).mockRejectedValue(new ApiError(404, null))
      const { result } = renderBoard()
      start(result, "e2", "todo")

      await drop(result, over("col:done"))

      expect(column("todo")).toEqual({ total: 2, ids: ["e1", "e3"] })
      expect(column("done")).toEqual({ total: 2, ids: ["d1", "d2"] })
      expect(result.current.board.state.pending.size).toBe(0)
    })

    it("a drop on the card's own placeholder uses the card it appeared next to", async () => {
      const { result } = renderBoard()
      start(result, "e1", "todo")
      hover(result, over("d2", "done"))
      await waitFor(() => expect(preview(result, "e1")).toBeDefined())

      await drop(result, over("e1", "done"))

      expect(sentBody().position > "a1" && sentBody().position < "a2").toBe(true)
    })
  })

  describe("onDragMove", () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it("previews the card in the hovered column once the pointer settles", async () => {
      const { result } = renderBoard()
      start(result, "e1", "todo")

      hover(result, over("d2", "done"))

      await waitFor(() => expect(preview(result, "e1")).toMatchObject({ destColValue: "done", axisValue: "done" }))
      expect(preview(result, "e1")!.position > "a1" && preview(result, "e1")!.position < "a2").toBe(true)
      expect(moveKanbanCard).not.toHaveBeenCalled()
    })

    it("previews a reorder inside the column with the axis value unchanged", async () => {
      const { result } = renderBoard()
      start(result, "e1", "todo")

      hover(result, over("e3", "todo"))

      await waitFor(() => expect(preview(result, "e1")).toMatchObject({ destColValue: "todo", axisValue: "todo" }))
      expect(preview(result, "e1")!.position > "a3").toBe(true)
    })

    it("only the last column hovered within the settle delay is previewed", async () => {
      cacheColumn(null, [])
      const { result } = renderBoard()
      start(result, "e1", "todo")
      hover(result, over("col:done"))

      hover(result, over("col:__null__"))

      await waitFor(() => expect(preview(result, "e1")).toMatchObject({ destColValue: null }))
    })

    // Fake timers only here: "no preview appears" has nothing to await, and the delay is a plain
    // setTimeout with no clock to inject.
    it.each([
      ["a reorder while a sort is active", { activeSort: true }, over("e3", "todo")],
      ["the null column of a required axis", { axisBranch: requiredAxis }, over("col:__null__")],
      ["nothing", {}, null],
    ])("hovering %s previews no move", (_name, options, target) => {
      vi.useFakeTimers()
      const { result } = renderBoard(options)
      start(result, "e1", "todo")

      hover(result, target)
      act(() => {
        vi.advanceTimersByTime(KANBAN_SETTLE_MS)
      })

      expect(result.current.board.state.pending.size).toBe(0)
    })
  })

  describe("onDragCancel", () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it("rolls back the preview and drops the pending one", () => {
      vi.useFakeTimers()
      const { result } = renderBoard()
      start(result, "e1", "todo")
      hover(result, over("col:done"))

      act(() => result.current.drag.onDragCancel({} as DragCancelEvent))
      act(() => {
        vi.advanceTimersByTime(KANBAN_SETTLE_MS)
      })

      expect(result.current.board.state.pending.size).toBe(0)
      expect(result.current.board.state.snapshots.size).toBe(0)
      expect(result.current.drag.getActiveId()).toBeNull()
    })
  })
})
