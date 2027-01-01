// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { DashboardLayout, EffectivePermissions } from '@beechcms/core'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { BuilderPane } from './builder-pane'
import { builderDialogWidth } from './builder-size'
import { useBuilderSession } from './use-builder-session'
import { useStoredLayout } from './use-stored-layout'

export interface DashboardBuilderDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly initialLayout: DashboardLayout
  /** Width of the dashboard's content area on screen, which the dialog is sized from (see `builderDialogWidth`). */
  readonly referenceWidth?: number
  /** Opened because a draft was found after a reload: if it turns out to be stale the dialog closes again. */
  readonly recovering?: boolean
}

/** The shape of a page while its layout loads, so the content fades in over a frame instead of popping in. */
function BuilderSkeleton() {
  return (
    <div className="flex-1 space-y-4 px-6 pt-1" aria-hidden>
      <div className="flex gap-2">
        <Skeleton className="h-8 w-24 rounded-full" />
        <Skeleton className="h-8 w-20 rounded-full" />
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="space-y-3 rounded-lg border p-3">
          <Skeleton className="h-5 w-40" />
          <div className="grid grid-cols-12 gap-3">
            <Skeleton className="col-span-8 h-32 rounded-lg" />
            <Skeleton className="col-span-4 h-32 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function DashboardBuilderDialog({
  open,
  onOpenChange,
  initialLayout,
  referenceWidth,
  recovering = false,
}: Readonly<DashboardBuilderDialogProps>) {
  const { t } = useTranslation()
  const [isDragging, setIsDragging] = React.useState(false)
  const stored = useStoredLayout({ open, recovering, initialLayout, onOpenChange })

  return (
    <Dialog open={open} onOpenChange={stored.handleOpenChange}>
      <DialogContent
        // The overlay fades as long as the content (its default is 100ms against the content's 200ms), so the
        // blurred backdrop does not snap away while the dialog is still half visible.
                className="flex h-[90vh] max-h-[90vh] flex-col gap-0 p-0 data-open:zoom-in-100 data-closed:zoom-out-100"
        // Inline, and with the max-width lifted: the width is measured, and the default `sm:max-w-*` would cap it.
        style={{ width: builderDialogWidth(referenceWidth), maxWidth: "96vw" }}
        // Esc belongs to a drag in flight (it cancels it); it must not also close the builder.
        onEscapeKeyDown={(event) => { if (isDragging) event.preventDefault() }}
        onInteractOutside={(event) => { if (isDragging) event.preventDefault() }}
      >
        <DialogHeader className="px-6 pb-2 pt-6">
          <DialogTitle className="text-xl font-bold leading-tight">{t('dashboard.builder.title')}</DialogTitle>
        </DialogHeader>
        {stored.isLoading ? (
          <BuilderSkeleton />
        ) : (
          <div className="flex min-h-0 flex-1 animate-in flex-col duration-(--duration-enter) fade-in-0">
            <BuilderPaneController
              serverLayout={stored.serverLayout}
              initialLayout={stored.draftSource}
              updatedAt={stored.updatedAt}
              permissions={stored.permissions}
              onDraggingChange={setIsDragging}
              onClose={() => stored.handleOpenChange(false)}
              onMutated={stored.refetch}
              onConflict={() => stored.setConflictOpen(true)}
            />
          </div>
        )}
      </DialogContent>
      <ConfirmDialog
        open={stored.conflictOpen}
        onOpenChange={stored.setConflictOpen}
        title={t('dashboard.builder.conflict.title')}
        description={t('dashboard.builder.conflictDesc')}
        onConfirm={stored.reloadAfterConflict}
      />
    </Dialog>
  )
}

interface BuilderPaneControllerProps {
  /** The layout the server holds (null: nothing stored), to tell whether a kept draft still applies. */
  readonly serverLayout: DashboardLayout | null
  readonly initialLayout: DashboardLayout
  readonly updatedAt: number | null
  readonly permissions: EffectivePermissions
  readonly onDraggingChange: (dragging: boolean) => void
  readonly onClose: () => void
  readonly onMutated: () => void
  readonly onConflict: () => void
}

function BuilderPaneController({
  serverLayout,
  initialLayout,
  updatedAt,
  permissions,
  onDraggingChange,
  onClose,
  onMutated,
  onConflict,
}: Readonly<BuilderPaneControllerProps>) {
  const session = useBuilderSession({ serverLayout, initialLayout, updatedAt, permissions, onClose, onMutated, onConflict })

  return (
    <BuilderPane
      serverLayout={serverLayout}
      ops={session.ops}
      isSaving={session.isSaving}
      onSave={session.save}
      onReset={session.reset}
      onClose={onClose}
      onDraggingChange={onDraggingChange}
      permissions={permissions}
      hasStoredLayout={updatedAt !== null}
    />
  )
}
