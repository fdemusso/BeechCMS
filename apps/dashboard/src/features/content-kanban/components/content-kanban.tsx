import * as React from 'react'
import { DndContext, DragOverlay } from '@dnd-kit/core'
import { kanbanColumnEntryValue, resolveKanbanConfig } from '@beechcms/core'
import type { Branch, KanbanColumnDescriptor, FilterGroup } from '@beechcms/core'
import { useTranslation } from 'react-i18next'
import { useKanbanColumns } from '../hooks/use-kanban-columns'
import { KanbanColumn } from './kanban-column'
import { KanbanCard } from './kanban-card'
import { usePermissions } from "@/features/shared/hooks/use-permissions"
import { useBoardMaxHeight } from '../hooks/use-board-max-height'
import { useKanbanColumnCards } from '../hooks/use-kanban-column-cards'
import { useKanbanColumnQuery } from '../hooks/use-kanban-column-query'
import { useKanbanBoard } from '../utils/use-kanban-board'
import { useKanbanDrag } from '../utils/use-kanban-drag'
import type { PendingMove } from '../utils/kanban-pending-cards'
import { KANBAN_COLUMN_WIDTH_PX, KANBAN_COLUMN_PADDING_PX } from '../constants'
import type { ContentKanbanProps, KanbanBoardConfig, KanbanCardDisplayModel, KanbanCardOptions } from '../types'
import { NO_ELEMENT_FORMATTER, type ElementFormatter } from '@/lib/conditional-format'

// For now canEdit defaults to true; integrate with permission system when available
const DEFAULT_CAN_EDIT = true

interface ColumnProps {
  seedSlug: string
  seed: import('@beechcms/core').Seed
  axisBranch: Branch
  col: KanbanColumnDescriptor
  config: KanbanBoardConfig
  activeFilters: FilterGroup[]
  search: string
  collapsed: boolean
  canEdit: boolean
  canCreate: boolean
  sortActive: boolean
  pendingCards: ReadonlyMap<string, PendingMove>
  cardConfig?: import('@beechcms/core').KanbanCardConfig
  formatElement: ElementFormatter
  cardOptions: KanbanCardOptions
  tinted: boolean
  onToggleCollapse: () => void
  onEdit: (id: string) => void
  onCreateEntry?: () => void
}

function KanbanColumnConnected({
  seedSlug, seed, axisBranch, col, config, activeFilters, search, collapsed,
  canEdit, canCreate, sortActive, pendingCards, cardConfig, formatElement, cardOptions, tinted,
  onToggleCollapse, onEdit, onCreateEntry,
}: ColumnProps) {
  const fetchState = useKanbanColumnQuery(seedSlug, axisBranch, col, config, activeFilters, search, seed, cardConfig, formatElement)
  const cards = useKanbanColumnCards({
    seedSlug, axisBranchId: config.axisBranchId, axisBranch, colValue: col.value, cards: fetchState.cards, pendingCards, seed, cardConfig, formatElement,
  })

  // A fallback column only surfaces entries that would otherwise fit no column; empty, it is noise.
  if (col.fallback && fetchState.total === 0 && cards.length === 0) return null

  return (
    <KanbanColumn
      colValue={col.value}
      label={col.label}
      color={col.color}
      tinted={tinted}
      cardOptions={cardOptions}
      fetchState={fetchState}
      cards={cards}
      collapsed={collapsed}
      canEdit={canEdit}
      canCreate={canCreate}
      sortActive={sortActive}
      acceptsDrops={!col.fallback}
      onToggleCollapse={onToggleCollapse}
      onEdit={onEdit}
      onCreateEntry={col.fallback ? undefined : onCreateEntry}
    />
  )
}

export function ContentKanban({
  seed,
  seedSlug,
  isLoading,
  onEdit,
  onCreateEntry,
  activeFilters = [],
  search = '',
  kanbanConfig,
  setKanbanConfig,
  cardConfig,
  formatElement = NO_ELEMENT_FORMATTER,
}: ContentKanbanProps) {
  const { t } = useTranslation()
  const { can } = usePermissions()
  const compat = React.useMemo(() => resolveKanbanConfig(seed), [seed])

  const axisBranch = React.useMemo(
    () => seed.branches.find(b => b.id === kanbanConfig.axisBranchId),
    [seed.branches, kanbanConfig.axisBranchId],
  )

  const columns = useKanbanColumns(axisBranch, kanbanConfig)

  const cardOptions = React.useMemo<KanbanCardOptions>(() => ({
    size: kanbanConfig.cardSize ?? 'comfortable',
    wrapTitle: kanbanConfig.wrapTitle ?? true,
    showFieldLabels: kanbanConfig.showFieldLabels ?? true,
  }), [kanbanConfig.cardSize, kanbanConfig.wrapTitle, kanbanConfig.showFieldLabels])

  // Conditional formats paint the cards: a tinted column behind them would clash, so the tint steps aside.
  const tinted = (kanbanConfig.colorColumns ?? true) && formatElement === NO_ELEMENT_FORMATTER

  const [collapsed, setCollapsed] = React.useState<Set<string>>(
    () => new Set(kanbanConfig.collapsedColumnValues),
  )

  const toggleCollapse = React.useCallback((value: string | null) => {
    const next = new Set(collapsed)
    const key = value ?? '__null__'
    if (next.has(key)) { next.delete(key) } else { next.add(key) }
    setCollapsed(next)
    setKanbanConfig({ ...kanbanConfig, collapsedColumnValues: [...next] })
  }, [collapsed, kanbanConfig, setKanbanConfig])

  const boardRef = React.useRef<HTMLDivElement>(null)
  useBoardMaxHeight(boardRef)

  const { state: boardState, dispatch } = useKanbanBoard()
  const [touchDragActive, setTouchDragActive] = React.useState(false)
  const [activeCard, setActiveCard] = React.useState<KanbanCardDisplayModel | null>(null)

  const activeSort = false

  const drag = useKanbanDrag({
    seedSlug,
    axisBranchId: kanbanConfig.axisBranchId ?? '',
    axisBranch: axisBranch!,
    canEdit: DEFAULT_CAN_EDIT,
    activeSort,
    activeFilters,
    search,
    sort: kanbanConfig.sort,
    dispatch,
  })

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-muted-foreground text-sm">{t('kanban.board.loading')}</div>
      </div>
    )
  }

  if (!compat.compatible) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-16">
        <p className="text-muted-foreground text-sm">
          {compat.reason === 'drafts-enabled'
            ? t('kanban.board.draftsEnabled')
            : t('kanban.board.noCompatibleField')}
        </p>
      </div>
    )
  }

  if (!kanbanConfig.axisBranchId) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-16">
        <p className="text-sm text-muted-foreground">
          {t('toolbar.settings.selectAxisField')}
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3 h-full">
      <DndContext
        sensors={drag.sensors}
        collisionDetection={drag.collisionDetection}
        onDragStart={(e) => {
          setTouchDragActive(true)
          drag.onDragStart(e)
          const model = e.active.data.current?.model as KanbanCardDisplayModel | undefined
          if (model) {
            setActiveCard(model)
          }
        }}
        onDragMove={drag.onDragMove}
        onDragEnd={(e) => {
          setTouchDragActive(false)
          void drag.onDragEnd(e)
          setActiveCard(null)
        }}
        onDragCancel={(e) => {
          setTouchDragActive(false)
          drag.onDragCancel(e)
          setActiveCard(null)
        }}
      >
        <div
          ref={boardRef}
          className="overflow-x-auto"
          style={{
            display: 'grid',
            gridAutoFlow: 'column',
            gridAutoColumns: `${KANBAN_COLUMN_WIDTH_PX}px`,
            gap: KANBAN_COLUMN_PADDING_PX * 2,
            justifyContent: 'start',
            maxHeight: 'var(--kanban-board-max, calc(100vh - 14rem))',
            touchAction: touchDragActive ? 'none' : 'pan-y',
          }}
        >
          {axisBranch && columns.map(col => {
            const colKey = col.value ?? '__null__'
            return (
              <KanbanColumnConnected
                key={colKey}
                seedSlug={seedSlug}
                seed={seed}
                axisBranch={axisBranch}
                cardConfig={cardConfig}
                formatElement={formatElement}
                cardOptions={cardOptions}
                tinted={tinted}
                col={col}
                config={kanbanConfig}
                activeFilters={activeFilters}
                search={search}
                collapsed={collapsed.has(colKey)}
                canEdit={can('content:update', seedSlug)}
                canCreate={can('content:create', seedSlug)}
                sortActive={activeSort}
                pendingCards={boardState.pending}
                onToggleCollapse={() => toggleCollapse(col.value)}
                onEdit={onEdit}
                onCreateEntry={onCreateEntry
                  ? () => onCreateEntry(col.value != null ? { [axisBranch.alias]: kanbanColumnEntryValue(axisBranch, col.value) } : {})
                  : undefined}
              />
            )
          })}
        </div>

        <DragOverlay>
          {activeCard ? (
            <div 
              className="rotate-1 opacity-95"
              style={{ width: KANBAN_COLUMN_WIDTH_PX - (2 * KANBAN_COLUMN_PADDING_PX), boxSizing: 'border-box' }}
            >
              <KanbanCard 
                model={activeCard} 
                canEdit={false} 
                sortActive={false} 
                onEdit={() => {}} 
                isDragging={false}
                options={cardOptions}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}
