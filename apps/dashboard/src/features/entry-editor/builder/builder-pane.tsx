// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { DndContext, DragOverlay } from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
  horizontalListSortingStrategy,
} from '@dnd-kit/sortable'
import { ArrowLeft, Plus, Loader as Loader2 } from '@/components/icons'
import type { Seed, Branch } from '@beechcms/core'
import { LAYOUT_TAB_LABEL_MAX } from '@beechcms/core'

import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { FOOTER_RADIUS } from './footer-style'
import { BuilderTabPill } from '@/components/builder/tab-pill'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { SectionCard } from './section-card'
import { DragPreview } from './drag-preview'
import { BuilderDragContext } from '@/components/builder/layout-dnd'
import { builderCollisionDetection, dragIds, useBuilderDnd } from './use-builder-dnd'
import { useLayoutDraftPersistence } from './use-layout-draft-persistence'
import { useLayoutSession } from './use-layout-session'

export interface BuilderPaneProps {
  seed: Seed
  branchById: Record<string, Branch>
  onClose: () => void
  /** Told when a drag starts and ends, so the host can keep `Esc` (which cancels a drag) from closing it. */
  onDraggingChange?: (dragging: boolean) => void
}

export function BuilderPane({ seed, branchById, onClose, onDraggingChange }: Readonly<BuilderPaneProps>) {
  const { t } = useTranslation()
  const { ops, isSaving, save, reset } = useLayoutSession(seed, onClose)
  const { draft, activeTabId, isDirty } = ops

  const [showResetConfirm, setShowResetConfirm] = React.useState(false)

  const [renamingTabId, setRenamingTabId] = React.useState<string | null>(null)
  const [renameTabValue, setRenameTabValue] = React.useState('')

  const dnd = useBuilderDnd({ ops, branchById })
  // Any drag — field, column, section or tab — freezes the footer: a click mid-drag would save, reset or
  // close a layout that is half-moved. At the drop the buttons go back to their own rules.
  const isDragging = dnd.preview !== null

  React.useEffect(() => {
    onDraggingChange?.(isDragging)
    return () => onDraggingChange?.(false)
  }, [isDragging, onDraggingChange])

  useLayoutDraftPersistence({ seed, draft, saved: ops.saved, isDirty, isDragging })

  const activeTab = draft.tabs.find((t) => t.id === activeTabId) ?? draft.tabs[0]
  // Keeps its identity while fields only move around, so the columns' memoised "Add field" lists are not rebuilt.
  const availableBranches = ops.getAvailableBranches()

  const tabDragIds = draft.tabs.map((t) => dragIds.tab(t.id))
  const sectionDragIds = (activeTab?.sections ?? []).map((s) => dragIds.section(activeTab?.id ?? '', s.id))

  async function handleResetConfirmed() {
    await reset()
    setShowResetConfirm(false)
  }

  function commitTabRename() {
    if (renamingTabId && renameTabValue.trim()) {
      ops.renameTab(renamingTabId, renameTabValue.trim())
    }
    setRenamingTabId(null)
  }

  return (
    <>
      {/* ── Scrollable body ── */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-6 pt-1 pb-4 min-w-0 max-w-full">
        <DndContext
          sensors={dnd.sensors}
          collisionDetection={builderCollisionDetection}
          onDragStart={dnd.onDragStart}
          onDragMove={dnd.onDragMove}
          onDragEnd={dnd.onDragEnd}
          onDragCancel={dnd.onDragCancel}
        >
          <BuilderDragContext.Provider value={dnd.dragState}>
          {/* The spacing lives on this wrapper, not on the scroll container: DndContext appends its own
              elements (screen reader text, live region) after the content, and with `space-y` on the
              container they took part in the spacing and the box grew by 16px a moment after mounting. */}
          <div className="space-y-4">

          {/* Tab strip */}
          <SortableContext items={tabDragIds} strategy={horizontalListSortingStrategy}>
            <div className="flex items-center gap-0.5 flex-wrap">
              {draft.tabs.map((tab, idx) => (
                <TabPill
                  key={tab.id}
                  tab={tab}
                  isActive={tab.id === activeTabId}
                  isDefault={idx === 0}
                  dragId={dragIds.tab(tab.id)}
                  isRenaming={renamingTabId === tab.id}
                  renameValue={renameTabValue}
                  onSetActive={() => ops.setActiveTabId(tab.id)}
                  onStartRename={() => { setRenameTabValue(tab.label); setRenamingTabId(tab.id) }}
                  onRenameChange={setRenameTabValue}
                  onRenameCommit={commitTabRename}
                  onRenameCancel={() => setRenamingTabId(null)}
                  onSetDefault={() => ops.reorderTabs(idx, 0)}
                  onDelete={() => {
                    if (draft.tabs.length <= 1) return
                    const nextTab = draft.tabs.find((t) => t.id !== tab.id)
                    ops.removeTab(tab.id)
                    if (nextTab) ops.setActiveTabId(nextTab.id)
                  }}
                  canDelete={draft.tabs.length > 1}
                />
              ))}
              <Button type="button" variant="ghost" size="sm" className="gap-1 text-muted-foreground"
                onClick={() => { ops.addTab() }}>
                <Plus className="size-4" />
                {t('layoutBuilder.addTab')}
              </Button>
            </div>
          </SortableContext>

          {/* Section list */}
          {activeTab && (
            <SortableContext items={sectionDragIds} strategy={verticalListSortingStrategy}>
              <div className="space-y-3">
                {activeTab.sections.map((section) => (
                  <SectionCard
                    key={section.id}
                    tabId={activeTab.id}
                    section={section}
                    branchById={branchById}
                    availableBranches={availableBranches}
                    ops={ops.actions}
                  />
                ))}
              </div>
            </SortableContext>
          )}

          <Button type="button" variant="outline" className={`w-full ${FOOTER_RADIUS}`}
            onClick={() => activeTab && ops.addSection(activeTab.id, 2)}>
            <Plus className="size-4 mr-2" />
            {t('layoutBuilder.addSection')}
          </Button>
          </div>
          </BuilderDragContext.Provider>

          {/* In a portal on <body>: the builder sits inside a dialog positioned with a CSS transform, which
              becomes the reference of the overlay's `position: fixed` and shifts it away from the pointer. */}
          {createPortal(
            <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}>
              {dnd.preview ? <DragPreview info={dnd.preview} /> : null}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      </div>

      {/* ── Footer — same layout as the form footer ── */}
      <div className="flex-shrink-0 flex items-center justify-end px-6 py-4">
        <ButtonGroup>
          <ButtonGroup>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={FOOTER_RADIUS}
              aria-label={t('common.action.back')}
              onClick={onClose}
              disabled={isDragging}
            >
              <ArrowLeft />
            </Button>
          </ButtonGroup>
          <ButtonGroup>
            <Button type="button" variant="outline" className={`${FOOTER_RADIUS} font-normal`} onClick={() => setShowResetConfirm(true)} disabled={isDragging}>
              {t('layoutBuilder.reset')}
            </Button>
            <Button type="button" variant="outline" className={`${FOOTER_RADIUS} font-normal`} onClick={save} disabled={!isDirty || isSaving || isDragging}>
              {isSaving && <Loader2 className="size-4 animate-spin" />}
              {t('common.action.save')}
            </Button>
          </ButtonGroup>
        </ButtonGroup>
      </div>

      {/* Reset confirm */}
      <ConfirmDialog
        open={showResetConfirm}
        onOpenChange={setShowResetConfirm}
        title={t('layoutBuilder.resetConfirm.title')}
        description={t('layoutBuilder.resetConfirmDesc')}
        onConfirm={handleResetConfirmed}
      />

    </>
  )
}

// ── TabPill ──────────────────────────────────────────────────────────────────

interface TabPillProps {
  tab: { id: string; label: string }
  isActive: boolean
  /** The first tab is the one the entry opens on. */
  isDefault: boolean
  dragId: string
  isRenaming: boolean
  renameValue: string
  onSetActive: () => void
  onStartRename: () => void
  onRenameChange: (v: string) => void
  onRenameCommit: () => void
  onRenameCancel: () => void
  onSetDefault: () => void
  onDelete: () => void
  canDelete: boolean
}

function TabPill({ tab, ...rest }: Readonly<TabPillProps>) {
  const { t } = useTranslation()
  return (
    <BuilderTabPill
      {...rest}
      label={tab.label}
      dragType="tab"
      maxLength={LAYOUT_TAB_LABEL_MAX}
      labels={{
        defaultBadge: t('layoutBuilder.defaultTab.badge'),
        rename: t('layoutBuilder.tabMenu.rename'),
        setDefault: t('layoutBuilder.tabMenu.setDefault'),
        delete: t('layoutBuilder.tabMenu.delete'),
      }}
    />
  )
}
