import i18n from 'i18next'
import { useRef, useCallback, useEffect } from 'react'
import {
  useSensors,
  useSensor,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  closestCenter,
  type DragStartEvent,
  type DragEndEvent,
  type DragMoveEvent,
  type DragCancelEvent,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { isKanbanAxisRequired, kanbanColumnFilter, type Branch, type FilterGroup, type KanbanConfig, type KanbanMoveBody } from '@beechcms/core'
import { moveKanbanCard } from '@/lib/content-api'
import type { ContentListWithMeta } from '@/lib/content-api'
import { positionBetween } from './fractional'
import { colValueFromDroppableId, resequenceCards, computeReorderBounds } from './kanban-reorder'
import type { KanbanBoardAction, DragSnapshot } from './use-kanban-board'
import { KANBAN_SETTLE_MS, KANBAN_POSITION_REBALANCE_THRESHOLD } from '../constants'
import type { KanbanCardDisplayModel } from '../types'
import { buildKanbanCardDisplayModel } from './kanban-card-display'
import { isApiError } from '@/lib/http/api-error'

interface UseKanbanDragOptions {
  seedSlug: string
  axisBranchId: string
  axisBranch: Branch
  canEdit: boolean
  activeSort: boolean
  activeFilters: FilterGroup[]
  search: string
  sort: KanbanConfig['sort']
  dispatch: (action: KanbanBoardAction) => void
}

/** A cross-column drop on the null column of a required axis would empty a required field (the server answers 422). */
export function isBlockedKanbanDrop(axisBranch: Branch, destColValue: string | null, isSameColumn: boolean): boolean {
  return !isSameColumn && destColValue === null && isKanbanAxisRequired(axisBranch)
}

/**
 * Mirrors the queryKey useKanbanColumnQuery assigns a column's useInfiniteQuery
 * cache entry. Must stay byte-identical to that key shape — a key that is only a
 * prefix of it matches every stale cache entry left behind by a changed search or
 * filter, not just the one the board is currently rendering (#753).
 */
function kanbanQueryKey(
  seedSlug: string,
  axisBranchId: string,
  axisBranch: Branch,
  colValue: string | null,
  activeFilters: FilterGroup[],
  search: string,
  sort: KanbanConfig['sort'],
): unknown[] {
  const allFilters: FilterGroup[] = [kanbanColumnFilter(axisBranch, colValue), ...activeFilters]
  return ['kanban', seedSlug, axisBranchId, colValue, allFilters, search, sort]
}

export function getCardsFromCache(
  queryClient: QueryClient,
  seedSlug: string,
  axisBranchId: string,
  axisBranch: Branch,
  colValue: string | null,
  activeFilters: FilterGroup[],
  search: string,
  sort: KanbanConfig['sort'],
): KanbanCardDisplayModel[] {
  const queryKey = kanbanQueryKey(seedSlug, axisBranchId, axisBranch, colValue, activeFilters, search, sort)
  const cached = queryClient.getQueriesData<InfiniteData<ContentListWithMeta>>({ queryKey })
  const cards: KanbanCardDisplayModel[] = []
  for (const [, data] of cached) {
    if (!data) continue
    for (const page of data.pages) {
      for (const item of page.items) {
        cards.push(buildKanbanCardDisplayModel(item, axisBranch, colValue))
      }
    }
  }

  const { cards: sorted, updatedPositions: updatedItemsMap } = resequenceCards(cards)
  const cacheUpdated = updatedItemsMap.size > 0

  if (cacheUpdated) {
    queryClient.setQueriesData<InfiniteData<ContentListWithMeta>>(
      { queryKey },
      (old) => {
        if (!old) return old
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item: any) => {
              if (updatedItemsMap.has(item.id)) {
                return { ...item, position: updatedItemsMap.get(item.id) }
              }
              return item
            }),
          })),
        }
      },
    )
  }

  return sorted
}

export function useKanbanDrag(opts: UseKanbanDragOptions) {
  const queryClient = useQueryClient()

  // Stable refs — never trigger re-renders, safe to read inside async callbacks
  const optsRef = useRef(opts)
  useEffect(() => {
    optsRef.current = opts
  })

  const activeIdRef = useRef<string | null>(null)
  const snapshotRef = useRef<DragSnapshot | null>(null)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const committedColValueRef = useRef<string | null | undefined>(undefined)
  const committedOverIdRef = useRef<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function clearTimerAndRefs() {
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
    }
    committedOverIdRef.current = null
    committedColValueRef.current = undefined
  }

  const onDragStart = useCallback((event: DragStartEvent) => {
    const { canEdit, dispatch, seedSlug, axisBranchId, axisBranch, activeFilters, search, sort } = optsRef.current
    if (!canEdit) return
    const entryId = String(event.active.id)
    activeIdRef.current = entryId

    const activeData = event.active.data.current as Record<string, unknown> | undefined
    const srcColValue: string | null = (activeData?.colValue as string | null | undefined) ?? null

    const cards = getCardsFromCache(queryClient, seedSlug, axisBranchId, axisBranch, srcColValue, activeFilters, search, sort)
    const card = cards.find(c => c.entryId === entryId)

    const snapshot: DragSnapshot = {
      entryId,
      sourceColValue: srcColValue,
      sourcePosition: card?.position ?? null,
      sourceAxisValue: card?.axisValue ?? null,
    }
    snapshotRef.current = snapshot
    dispatch({ type: 'DRAG_START', snapshot })
  }, [queryClient])

  const onDragMove = useCallback((event: DragMoveEvent) => {
    const over = event.over
    if (!over) return

    const overColValue = over.data.current?.colValue !== undefined
      ? (over.data.current.colValue as string | null)
      : colValueFromDroppableId(String(over.id))

    if (committedColValueRef.current === overColValue && committedOverIdRef.current === String(over.id)) return

    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current)

    settleTimerRef.current = setTimeout(() => {
      committedOverIdRef.current = String(over.id)
      committedColValueRef.current = overColValue

      const entryId = activeIdRef.current
      const snapshot = snapshotRef.current
      if (!entryId || !snapshot) return

      const { seedSlug, axisBranchId, axisBranch, activeSort, activeFilters, search, sort, dispatch } = optsRef.current
      const isSameColumn = overColValue === snapshot.sourceColValue

      // KB-U22b: same-column reorder disabled while sort is active — bail before
      // sending DRAG_OPTIMISTIC so the card never enters pending state.
      if (isSameColumn && activeSort) return
      if (isBlockedKanbanDrop(axisBranch, overColValue, isSameColumn)) return

      const srcCards = getCardsFromCache(queryClient, seedSlug, axisBranchId, axisBranch, snapshot.sourceColValue, activeFilters, search, sort)
      const destCards = isSameColumn ? srcCards : getCardsFromCache(queryClient, seedSlug, axisBranchId, axisBranch, overColValue, activeFilters, search, sort)

      let before: string | null = null
      let after: string | null = null

      if (isSameColumn) {
        ({ before, after } = computeReorderBounds(srcCards, entryId, String(over.id)))
      } else {
        const overCardIdx = destCards.findIndex(c => c.entryId === String(over.id))
        if (overCardIdx >= 0) {
          before = destCards[overCardIdx - 1]?.position ?? null
          after = destCards[overCardIdx]?.position ?? null
        } else {
          before = destCards[destCards.length - 1]?.position ?? null
          after = null
        }
        // Guard: if cache still has a collision after deduplication, clamp after to null
        // rather than letting positionBetween crash with "a0 >= a0".
        if (before !== null && after !== null && before >= after) after = null
      }

      const tempPosition = positionBetween(before, after)
      const card = srcCards.find(c => c.entryId === entryId)
      const newAxisValue = isSameColumn ? (card?.axisValue ?? null) : overColValue

      dispatch({
        type: 'DRAG_OPTIMISTIC',
        entryId,
        destColValue: overColValue,
        position: tempPosition,
        axisValue: newAxisValue,
      })
    }, KANBAN_SETTLE_MS)
  }, [queryClient])

  const onDragEnd = useCallback(async (event: DragEndEvent) => {
    const { seedSlug, axisBranchId, axisBranch, activeSort, activeFilters, search, sort, dispatch } = optsRef.current

    const entryId = activeIdRef.current
    const snapshot = snapshotRef.current
    // Save committedOverId BEFORE clearTimerAndRefs() zeros it out.
    // Needed when the user drops on the ghost (over.id === entryId) — the ghost shares
    // the dragged card's id but isn't in destCards cache yet; committedOverId is the
    // real card the ghost appeared next to.
    const savedCommittedOverId = committedOverIdRef.current

    clearTimerAndRefs()
    activeIdRef.current = null
    snapshotRef.current = null

    // KB-U09b: silent cancel when dropped outside any column
    if (!event.over || !entryId || !snapshot) {
      if (entryId) dispatch({ type: 'DRAG_ROLLBACK', entryId })
      return
    }

    const over = event.over
    // Always read destColValue from the live drop target — the ghost already carries
    // the correct colValue in its data, so reading savedCommittedColValue would give
    // a stale value when the user moves quickly to a third column after the ghost appeared.
    const destColValue: string | null = over.data.current?.colValue !== undefined
      ? (over.data.current.colValue as string | null)
      : colValueFromDroppableId(String(over.id))

    const srcColValue = snapshot.sourceColValue
    const isSameColumn = destColValue === srcColValue

    // KB-U22b: same-column reorder disabled while sort is active.
    // Rollback instead of bare return — prevents the card from freezing in
    // pending state if the settle timer fired before the drag ended.
    if ((isSameColumn && activeSort) || isBlockedKanbanDrop(axisBranch, destColValue, isSameColumn)) {
      dispatch({ type: 'DRAG_ROLLBACK', entryId })
      return
    }

    const srcCards = getCardsFromCache(queryClient, seedSlug, axisBranchId, axisBranch, srcColValue, activeFilters, search, sort)
    const destCards = isSameColumn ? srcCards : getCardsFromCache(queryClient, seedSlug, axisBranchId, axisBranch, destColValue, activeFilters, search, sort)

    // If the user drops on the ghost (over.id === entryId), the ghost isn't in the
    // cache yet — fall back to savedCommittedOverId (the real card the ghost appeared
    // next to). This applies to both same-column and cross-column drops.
    const rawOverId = String(over.id)
    const effectiveOverId =
      rawOverId === entryId && savedCommittedOverId !== null && savedCommittedOverId !== rawOverId
        ? savedCommittedOverId
        : rawOverId

    let before: string | null = null
    let after: string | null = null

    if (isSameColumn) {
      ({ before, after } = computeReorderBounds(srcCards, entryId, effectiveOverId))
    } else {
      // Cross-column: insert before the over card, or append at end if
      // the user dropped on the column background (over.id = droppable id).
      const overCardIdx = destCards.findIndex(c => c.entryId === effectiveOverId)
      if (overCardIdx >= 0) {
        before = destCards[overCardIdx - 1]?.position ?? null
        after = destCards[overCardIdx]?.position ?? null
      } else {
        before = destCards[destCards.length - 1]?.position ?? null
        after = null
      }
      // Guard: if cache still has a collision after deduplication, clamp after to null
      // rather than letting positionBetween crash with "a0 >= a0".
      if (before !== null && after !== null && before >= after) after = null
    }

    const newPosition = positionBetween(before, after)
    const card = srcCards.find(c => c.entryId === entryId)
    const newAxisValue = isSameColumn ? (card?.axisValue ?? null) : destColValue

    dispatch({ type: 'DRAG_OPTIMISTIC', entryId, destColValue, position: newPosition, axisValue: newAxisValue })

    let body: KanbanMoveBody
    if (isSameColumn) {
      body = { axisBranchId, position: newPosition }
    } else {
      body = { axisBranchId, position: newPosition, axis: { value: destColValue } }
    }

    // Find entry in cache before patching so we can insert it in dest
    let cachedEntry: unknown
    const srcCached = queryClient.getQueriesData<InfiniteData<ContentListWithMeta>>({
      queryKey: ['kanban', seedSlug, axisBranchId, srcColValue],
    })
    for (const [, data] of srcCached) {
      if (!data) continue
      for (const page of data.pages) {
        const found = page.items.find((i: any) => i.id === entryId)
        if (found) { cachedEntry = found; break }
      }
      if (cachedEntry) break
    }

    try {
      await moveKanbanCard(seedSlug, entryId, body)

      if (isSameColumn) {
        // Same-column reorder: update position in-place so the node stays in the DOM
        // while dnd-kit completes its pointer-release cycle. Removing the node here
        // would freeze all future drags until the page reloads (dnd-kit sensor crash).
        queryClient.setQueriesData<InfiniteData<ContentListWithMeta>>(
          { queryKey: ['kanban', seedSlug, axisBranchId, srcColValue] },
          (old) => {
            if (!old) return old
            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                items: page.items.map((item: any) =>
                  item.id === entryId ? { ...item, position: newPosition } : item,
                ),
              })),
            }
          },
        )
      } else {
        // Cross-column move: remove from source, insert at top of destination
        queryClient.setQueriesData<InfiniteData<ContentListWithMeta>>(
          { queryKey: ['kanban', seedSlug, axisBranchId, srcColValue] },
          (old) => {
            if (!old) return old
            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                total: Math.max(0, page.total - 1),
                items: page.items.filter((item: any) => item.id !== entryId),
              })),
            }
          },
        )

        const cachedData = ((cachedEntry as any)?.data as Record<string, unknown> | undefined) ?? {}
        const updatedEntry = {
          ...(cachedEntry as object ?? { id: entryId }),
          position: newPosition,
          [axisBranch.alias]: newAxisValue,
          data: {
            ...cachedData,
            [axisBranch.alias]: newAxisValue,
          },
        }
        queryClient.setQueriesData<InfiniteData<ContentListWithMeta>>(
          { queryKey: ['kanban', seedSlug, axisBranchId, destColValue] },
          (old: any) => {
            if (!old) return old
            return {
              ...old,
              pages: old.pages.map((page: any, i: number) =>
                i === 0
                  ? { ...page, total: page.total + 1, items: [updatedEntry, ...page.items] }
                  : page,
              ),
            }
          },
        )
      }

      dispatch({ type: 'DRAG_COMMIT', entryId })

      if (newPosition.length > KANBAN_POSITION_REBALANCE_THRESHOLD) {
        // Rebalance is OPTIONAL (Ponytail-gated) — skipped in v1
      }
    } catch (err: unknown) {
      if (isApiError(err) && err.status === 404) {
        queryClient.setQueriesData<InfiniteData<ContentListWithMeta>>(
          { queryKey: ['kanban', seedSlug, axisBranchId, srcColValue] },
          (old) => {
            if (!old) return old
            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                total: Math.max(0, page.total - 1),
                items: page.items.filter((item: any) => item.id !== entryId),
              })),
            }
          },
        )
        dispatch({ type: 'DRAG_REMOVE', entryId })
        toast.error(i18n.t('kanban.board.entryGone'))
      } else {
        dispatch({ type: 'DRAG_ROLLBACK', entryId })
        toast.error(i18n.t('kanban.board.moveFailed'))
      }
    }
  }, [queryClient])

  const onDragCancel = useCallback((_event: DragCancelEvent) => {
    const entryId = activeIdRef.current
    const { dispatch } = optsRef.current
    clearTimerAndRefs()
    activeIdRef.current = null
    snapshotRef.current = null
    if (entryId) {
      dispatch({ type: 'DRAG_ROLLBACK', entryId })
    }
  }, [])

  return {
    sensors,
    collisionDetection: closestCenter,
    onDragStart,
    onDragMove,
    onDragEnd,
    onDragCancel,
    getActiveId: () => activeIdRef.current,
  }
}
