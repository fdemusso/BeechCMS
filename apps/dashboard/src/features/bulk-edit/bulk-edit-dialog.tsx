// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { carriesLocalizedContent, resolvePolicies } from "@beechcms/core"
import type { Seed, Branch } from "@beechcms/core"

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { PendingValuesContext, usePendingValues } from "@/components/fields"
import { useBulkUpdate } from "@/features/content-management"

import {
  BulkEditFormStep,
  BulkEditConfirmStep,
  BulkEditExecutingStep,
  BulkEditResultStep,
} from "./bulk-edit-steps"
import { outcomeOfError, type BulkEditOutcome } from "./bulk-edit-outcome"
import { useBulkEditSelection } from "./hooks/use-bulk-edit-selection"

/** Step identifiers representing the states of the bulk edit wizard. */
type Step = "edit" | "confirm" | "executing" | "result"

/** Properties for the {@link BulkEditDialog} component. */
interface BulkEditDialogProps {
  /** Controls open/close visibility of the dialog. */
  open: boolean
  /** Callback fired when the open state changes. */
  onOpenChange: (open: boolean) => void
  /** The schema seed definition. */
  seed: Seed
  /** List of entry IDs selected for bulk editing. */
  selectedIds: string[]
  /** Display names by entry id; an id without one is shown as is. */
  entryLabels?: Readonly<Record<string, string>>
}

/**
 * Checks if a schema branch can be bulk edited based on its visibility and privacy policies.
 *
 * @param branch - The schema branch definition to inspect.
 * @returns True if the branch is visible, not encrypted, and holds no localized content.
 */
function isBulkEditable(branch: Branch): boolean {
  // The API refuses localized fields and sub-fields in bulk edit (it cannot merge one value into every locale).
  if (carriesLocalizedContent(branch)) return false
  const { visibility, privacy } = resolvePolicies(branch)
  if (visibility === "hidden") return false
  if (privacy !== "plain") return false
  return true
}

/**
 * BulkEditDialog component.
 * Provides a form to select a field and its new value (or relation changes),
 * a confirmation that states the change and the entries, and execute bulk update operations with progress monitoring.
 *
 * @param props - Component properties conforming to {@link BulkEditDialogProps}.
 */
export function BulkEditDialog({
  open,
  onOpenChange,
  seed,
  selectedIds,
  entryLabels,
}: BulkEditDialogProps) {
  const { t: translate } = useTranslation()
  const [step, setStep] = React.useState<Step>("edit")
  const selection = useBulkEditSelection(seed)
  const { branch: selectedBranch, isMulti, multiMode, value: fieldValue, isValueEmpty } = selection
  const [outcome, setOutcome] = React.useState<BulkEditOutcome | null>(null)
  const { hasPending, report: reportPending } = usePendingValues()

  const { mutateAsync: bulkUpdate, isPending } = useBulkUpdate(seed.slug)

  // Reset states when dialog closes
  const [prevOpen, setPrevOpen] = React.useState(open)
  if (prevOpen !== open) {
    setPrevOpen(open)
    if (!open) {
      setStep("edit")
      selection.select("")
      setOutcome(null)
    }
  }

  const editableBranches = React.useMemo(
    () => seed.branches.filter(isBulkEditable),
    [seed.branches]
  )

  const labelFor = (id: string) => entryLabels?.[id] ?? id

  const handleConfirm = async () => {
    if (!selectedBranch) return
    setStep("executing")

    try {
      const { updated, failed } = await bulkUpdate({
        ids: selectedIds,
        fields: { [selectedBranch.alias]: selection.toPayload(selectedBranch) },
      })
      setOutcome({ kind: "done", updated, failed })
    } catch (error) {
      setOutcome(outcomeOfError(error))
    }
    setStep("result")
  }

  return (
    <Dialog
      open={open}
      // Closing mid-request would drop the result the user has to see.
      onOpenChange={(next) => {
        if (next || step !== "executing") onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-lg" showCloseButton={step !== "executing"}>
        <DialogHeader>
          <DialogTitle>
            {translate("bulkEdit.title", { count: selectedIds.length })}
          </DialogTitle>
        </DialogHeader>

        {step === "edit" && (
          <PendingValuesContext value={reportPending}>
            <BulkEditFormStep
              editableBranches={editableBranches}
              selectedBranch={selectedBranch}
              selectionId={selection.id}
              onSelectedAliasChange={selection.select}
              isMulti={isMulti}
              multiMode={multiMode}
              onMultiModeChange={selection.setMultiMode}
              fieldValue={fieldValue}
              onFieldValueChange={selection.setValue}
              isInvalidJson={selection.isInvalidJson}
              canContinue={selection.isReady && !hasPending}
              onCancel={() => onOpenChange(false)}
              onNext={() => setStep("confirm")}
            />
          </PendingValuesContext>
        )}

        {step === "confirm" && selectedBranch && (
          <BulkEditConfirmStep
            branch={selectedBranch}
            mode={isMulti ? multiMode : null}
            value={fieldValue}
            isValueEmpty={isValueEmpty}
            entries={selectedIds.map((id) => ({ id, label: labelFor(id) }))}
            onBack={() => setStep("edit")}
            onConfirm={handleConfirm}
            isPending={isPending}
          />
        )}

        {/* Step 4 — Executing */}
        {step === "executing" && <BulkEditExecutingStep />}

        {/* Step 5 — Result */}
        {step === "result" && outcome && (
          <BulkEditResultStep
            outcome={outcome}
            selectedIds={selectedIds}
            labelFor={labelFor}
            seedSlug={seed.slug}
            onBack={() => setStep("edit")}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
