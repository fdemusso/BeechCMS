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
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { kanbanColumnFilter, type Branch, type FilterGroup, type KanbanConfig, type KanbanMoveBody } from '@beechcms/core'
import { moveKanbanCard } from '@/lib/content-api'
import {
  findCachedEntry,
  movedEntry,
  withCardFirst,
  withCardPositions,
  withoutCard,
  type KanbanColumnPages,
} from './kanban-cache'
import { columnOfDropTarget, isBlockedKanbanDrop, placeCard, resolveDropTargetId } from './kanban-drop'
import { resequenceCards } from './kanban-reorder'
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

export { isBlockedKanbanDrop }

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
  const cached = queryClient.getQueriesData<KanbanColumnPages>({ queryKey })
  const cards: KanbanCardDisplayModel[] = []
  for (const [, data] of cached) {
    if (!data) continue
    for (const page of data.pages) {
      for (const item of page.items) {
        cards.push(buildKanbanCardDisplayModel(item, axisBranch, colValue))
      }
    }
  }

  const { cards: sorted, updatedPositions } = resequenceCards(cards)
  if (updatedPositions.size > 0) {
    queryClient.setQueriesData<KanbanColumnPages>({ queryKey }, (old) => old && withCardPositions(old, updatedPositions))
  }

  return sorted
}

function readColumnCards(queryClient: QueryClient, opts: UseKanbanDragOptions, colValue: string | null) {
  const { seedSlug, axisBranchId, axisBranch, activeFilters, search, sort } = opts
  return getCardsFromCache(queryClient, seedSlug, axisBranchId, axisBranch, colValue, activeFilters, search, sort)
}

/** Where the dragged card would land on `overId`, or null when the board refuses the drop. */
function planDrop(
  queryClient: QueryClient,
  opts: UseKanbanDragOptions,
  drag: { entryId: string; srcColValue: string | null; destColValue: string | null; overId: string },
) {
  const { entryId, srcColValue, destColValue, overId } = drag
  const isSameColumn = destColValue === srcColValue
  // KB-U22b: same-column reorder disabled while sort is active
  if ((isSameColumn && opts.activeSort) || isBlockedKanbanDrop(opts.axisBranch, destColValue, isSameColumn)) return null

  const srcCards = readColumnCards(queryClient, opts, srcColValue)
  const destCards = isSameColumn ? srcCards : readColumnCards(queryClient, opts, destColValue)
  return { isSameColumn, ...placeCard({ entryId, overId, destColValue, isSameColumn, srcCards, destCards }) }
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
    const currentOpts = optsRef.current
    if (!currentOpts.canEdit) return
    const entryId = String(event.active.id)
    activeIdRef.current = entryId

    const activeData = event.active.data.current as Record<string, unknown> | undefined
    const srcColValue: string | null = (activeData?.colValue as string | null | undefined) ?? null

    const card = readColumnCards(queryClient, currentOpts, srcColValue).find(c => c.entryId === entryId)

    const snapshot: DragSnapshot = {
      entryId,
      sourceColValue: srcColValue,
      sourcePosition: card?.position ?? null,
      sourceAxisValue: card?.axisValue ?? null,
    }
    snapshotRef.current = snapshot
    currentOpts.dispatch({ type: 'DRAG_START', snapshot })
  }, [queryClient])

  const onDragMove = useCallback((event: DragMoveEvent) => {
    const over = event.over
    if (!over) return

    const overColValue = columnOfDropTarget(over)

    if (committedColValueRef.current === overColValue && committedOverIdRef.current === String(over.id)) return

    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current)

    settleTimerRef.current = setTimeout(() => {
      committedOverIdRef.current = String(over.id)
      committedColValueRef.current = overColValue

      const entryId = activeIdRef.current
      const snapshot = snapshotRef.current
      if (!entryId || !snapshot) return

      // A refused drop bails before DRAG_OPTIMISTIC, so the card never enters pending state.
      const currentOpts = optsRef.current
      const plan = planDrop(queryClient, currentOpts, {
        entryId,
        srcColValue: snapshot.sourceColValue,
        destColValue: overColValue,
        overId: String(over.id),
      })
      if (!plan) return

      currentOpts.dispatch({
        type: 'DRAG_OPTIMISTIC',
        entryId,
        destColValue: overColValue,
        position: plan.position,
        axisValue: plan.axisValue,
      })
    }, KANBAN_SETTLE_MS)
  }, [queryClient])

  const onDragEnd = useCallback(async (event: DragEndEvent) => {
    const currentOpts = optsRef.current
    const { seedSlug, axisBranchId, axisBranch, dispatch } = currentOpts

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
    const destColValue = columnOfDropTarget(over)
    const srcColValue = snapshot.sourceColValue

    const plan = planDrop(queryClient, currentOpts, {
      entryId,
      srcColValue,
      destColValue,
      overId: resolveDropTargetId(String(over.id), entryId, savedCommittedOverId),
    })
    // Rollback instead of bare return — prevents the card from freezing in
    // pending state if the settle timer fired before the drag ended.
    if (!plan) {
      dispatch({ type: 'DRAG_ROLLBACK', entryId })
      return
    }

    const { isSameColumn, position, axisValue } = plan
    dispatch({ type: 'DRAG_OPTIMISTIC', entryId, destColValue, position, axisValue })

    const body: KanbanMoveBody = isSameColumn
      ? { axisBranchId, position }
      : { axisBranchId, position, axis: { value: destColValue } }

    const columnKey = (colValue: string | null) => ['kanban', seedSlug, axisBranchId, colValue]
    const updateColumn = (colValue: string | null, update: (column: KanbanColumnPages) => KanbanColumnPages) =>
      queryClient.setQueriesData<KanbanColumnPages>({ queryKey: columnKey(colValue) }, (old) => old && update(old))

    // Find entry in cache before patching so we can insert it in dest
    const srcCached = queryClient.getQueriesData<KanbanColumnPages>({ queryKey: columnKey(srcColValue) })
    const cachedEntry = findCachedEntry(srcCached.map(([, column]) => column), entryId)

    try {
      await moveKanbanCard(seedSlug, entryId, body)

      if (isSameColumn) {
        // Same-column reorder: update position in-place so the node stays in the DOM
        // while dnd-kit completes its pointer-release cycle. Removing the node here
        // would freeze all future drags until the page reloads (dnd-kit sensor crash).
        updateColumn(srcColValue, (column) => withCardPositions(column, new Map([[entryId, position]])))
      } else {
        // Cross-column move: remove from source, insert at top of destination
        const entry = movedEntry(cachedEntry, { entryId, position, axisAlias: axisBranch.alias, axisValue })
        updateColumn(srcColValue, (column) => withoutCard(column, entryId))
        updateColumn(destColValue, (column) => withCardFirst(column, entry))
      }

      dispatch({ type: 'DRAG_COMMIT', entryId })

      if (position.length > KANBAN_POSITION_REBALANCE_THRESHOLD) {
        // Rebalance is OPTIONAL (Ponytail-gated) — skipped in v1
      }
    } catch (err: unknown) {
      if (isApiError(err) && err.status === 404) {
        updateColumn(srcColValue, (column) => withoutCard(column, entryId))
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
