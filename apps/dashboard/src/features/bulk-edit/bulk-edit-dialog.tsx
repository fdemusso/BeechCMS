// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { carriesLocalizedContent, isEffectivelyEmpty, isGroupValueEmpty, resolvePolicies } from "@beechcms/core"
import type { Seed, Branch } from "@beechcms/core"

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { PendingValuesContext, untouchedValue, usePendingValues } from "@/components/fields"
import { useBulkUpdate } from "@/features/content-management"
import type { BulkMultiRelMode, BulkFieldValue } from "@/features/content-management"
import { hasInvalidJsonText, parseJsonFieldValue } from "@/lib/json-field-value"

import {
  BulkEditFormStep,
  BulkEditConfirmStep,
  BulkEditExecutingStep,
  BulkEditResultStep,
} from "./bulk-edit-steps"
import { outcomeOfError, type BulkEditOutcome } from "./bulk-edit-outcome"

/** Step identifiers representing the states of the bulk edit wizard. */
type Step = "edit" | "confirm" | "executing" | "result"

/** The field being edited and its value so far. `id` changes with every choice, also of the same field again. */
interface Selection {
  id: number
  alias: string
  value: unknown
}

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
 * Checks if a given schema branch is a multi-value relation field.
 *
 * @param branch - The schema branch definition to inspect.
 * @returns True if the branch is a relation type and configured with `multiple: true`.
 */
function isMultiRelBranch(branch: Branch): boolean {
  return branch.type === "relation" && (branch as { multiple?: boolean }).multiple === true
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

/** True when writing `value` leaves the field without a value. */
function isEmptyFor(branch: Branch, value: unknown): boolean {
  return branch.type === "group"
    ? isGroupValueEmpty(value, branch.fields ?? [])
    : isEffectivelyEmpty(value, branch.type)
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
  const [selection, setSelection] = React.useState<Selection>({ id: 0, alias: "", value: null })
  const [multiMode, setMultiMode] = React.useState<BulkMultiRelMode>("replace")
  const [outcome, setOutcome] = React.useState<BulkEditOutcome | null>(null)
  const { hasPending, report: reportPending } = usePendingValues()

  const { mutateAsync: bulkUpdate, isPending } = useBulkUpdate(seed.slug)

  // Reset states when dialog closes
  const [prevOpen, setPrevOpen] = React.useState(open)
  if (prevOpen !== open) {
    setPrevOpen(open)
    if (!open) {
      setStep("edit")
      setSelection((current) => ({ id: current.id + 1, alias: "", value: null }))
      setOutcome(null)
      setMultiMode("replace")
    }
  }

  const editableBranches = React.useMemo(
    () => seed.branches.filter(isBulkEditable),
    [seed.branches]
  )

  const selectedBranch = React.useMemo(
    () => seed.branches.find((branch) => branch.alias === selection.alias) ?? null,
    [seed.branches, selection.alias]
  )

  const isMulti = selectedBranch ? isMultiRelBranch(selectedBranch) : false

  // A value belongs to the field it was typed for: switching field starts it over.
  const handleFieldChange = (alias: string) => {
    const branch = seed.branches.find((candidate) => candidate.alias === alias)
    setMultiMode("replace")
    setSelection((current) => ({ id: current.id + 1, alias, value: branch ? untouchedValue(branch) : null }))
  }

  // An editor can answer after its field was replaced (an upload that ends late): only the current one may write.
  const { id: selectionId, value: fieldValue } = selection
  const handleValueChange = React.useCallback(
    (value: unknown) => setSelection((current) => (current.id === selectionId ? { ...current, value } : current)),
    [selectionId]
  )

  const isValueEmpty = selectedBranch ? isEmptyFor(selectedBranch, fieldValue) : true
  const isInvalidJson = !!selectedBranch && hasInvalidJsonText(selectedBranch, fieldValue)
  // Adding or removing nothing changes nothing; replacing with nothing clears, which the confirm step says.
  const changesNothing = isMulti && multiMode !== "replace" && isValueEmpty
  const canReview = !!selectedBranch && !changesNothing && !isInvalidJson && !hasPending
  const labelFor = (id: string) => entryLabels?.[id] ?? id

  const handleConfirm = async () => {
    if (!selectedBranch) return
    setStep("executing")

    const fieldPayload: BulkFieldValue = isMulti
      ? { mode: multiMode, value: (fieldValue as string[]) ?? [] }
      : parseJsonFieldValue(selectedBranch, fieldValue, null)

    try {
      const { updated, failed } = await bulkUpdate({
        ids: selectedIds,
        fields: { [selectedBranch.alias]: fieldPayload },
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
              selectionId={selectionId}
              onSelectedAliasChange={handleFieldChange}
              isMulti={isMulti}
              multiMode={multiMode}
              onMultiModeChange={setMultiMode}
              fieldValue={fieldValue}
              onFieldValueChange={handleValueChange}
              isInvalidJson={isInvalidJson}
              canContinue={canReview}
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
