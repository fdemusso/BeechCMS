// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useQueryClient } from "@tanstack/react-query"
import type { Seed } from "@beechcms/core"
import { EntryEditorDialog } from "@/features/entry-editor"
import { ContentDeleteDialog } from "@/features/content-delete-dialog"
import { BulkEditDialog } from "@/features/bulk-edit"
import { AutomationPanel } from "@/features/automations"
import { ImportWizardDialog } from "@/features/content-transfer"
import type { ViewEntrySavedInfo } from "@/features/shared"
import { CONTENT_QUERY_KEYS, FACET_QUERY_KEYS } from "../consts/content.keys"

export interface ContentListModalsProps {
  seed: Seed
  slug: string | undefined
  deleteDialogOpen: boolean
  onOpenChangeDelete: (open: boolean) => void
  entryIdsToDelete: string[] | null
  onConfirmDelete: () => Promise<void>
  bulkEditOpen: boolean
  onOpenChangeBulkEdit: (open: boolean) => void
  selectedIds: string[]
  entryLabels?: Readonly<Record<string, string>>
  automationPanelOpen: boolean
  onOpenChangeAutomation: (open: boolean) => void
  target: { schemaSlug: string; entryId: string | undefined; isDraftContext: boolean } | null
  dialogOpen: boolean
  onCloseEntryEditor: () => void
  createDefaults?: Record<string, unknown>
  createFieldErrors?: readonly { field: string; message: string }[]
  readonly: boolean
  onSaved?: (info: ViewEntrySavedInfo) => void
  importWizardOpen: boolean
  onOpenChangeImportWizard: (open: boolean) => void
}

export function ContentListModals({
  seed,
  slug,
  deleteDialogOpen,
  onOpenChangeDelete,
  entryIdsToDelete,
  onConfirmDelete,
  bulkEditOpen,
  onOpenChangeBulkEdit,
  selectedIds,
  entryLabels,
  automationPanelOpen,
  onOpenChangeAutomation,
  target,
  dialogOpen,
  onCloseEntryEditor,
  createDefaults,
  createFieldErrors,
  readonly,
  onSaved,
  importWizardOpen,
  onOpenChangeImportWizard,
}: ContentListModalsProps) {
  const queryClient = useQueryClient()

  return (
    <>
      {slug && (
        <ImportWizardDialog
          open={importWizardOpen}
          onOpenChange={onOpenChangeImportWizard}
          seed={seed}
          onImportCompleted={() => {
            // The imported rows are new content entries; the list query must not keep serving the
            // pre-import page from cache. Invalidated here rather than inside the wizard, because
            // CONTENT_QUERY_KEYS belongs to this slice and content-transfer must not import it.
            void queryClient.invalidateQueries({ queryKey: CONTENT_QUERY_KEYS.lists() })
            void queryClient.invalidateQueries({ queryKey: FACET_QUERY_KEYS.bySlug(slug) })
          }}
        />
      )}

      {/* Modal Delete */}
      <ContentDeleteDialog
        open={deleteDialogOpen}
        onOpenChange={onOpenChangeDelete}
        seed={seed}
        entryIds={entryIdsToDelete}
        onConfirm={onConfirmDelete}
      />

      {/* Modal Bulk Edit */}
      <BulkEditDialog
        open={bulkEditOpen}
        onOpenChange={onOpenChangeBulkEdit}
        seed={seed}
        selectedIds={selectedIds}
        entryLabels={entryLabels}
      />

      <AutomationPanel
        open={automationPanelOpen}
        onOpenChange={onOpenChangeAutomation}
        seedSlug={seed.slug}
        seedDisplayName={seed.label}
        seedBranches={seed.branches}
      />

      {target && (
        <EntryEditorDialog
          schemaSlug={target.schemaSlug}
          entryId={target.entryId}
          isDraftContext={target.isDraftContext}
          open={dialogOpen}
          onClose={onCloseEntryEditor}
          defaultValues={createDefaults}
          initialFieldErrors={createFieldErrors}
          readonly={readonly}
          onSaved={onSaved}
        />
      )}
    </>
  )
}
