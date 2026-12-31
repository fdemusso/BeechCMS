// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { Branch } from "@beechcms/core"

import { DialogFooter } from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Label } from "@/components/ui/label"
import { FieldDisplay, FieldEdit } from "@/components/fields"
import { downloadCsv } from "@/lib/download-csv"
import type { BulkMultiRelMode } from "@/features/content-management"
import type { BulkEditOutcome } from "./bulk-edit-outcome"

/** Properties for the {@link BulkEditFormStep} component. */
export interface BulkEditFormStepProps {
  /** List of branches available for bulk editing. */
  editableBranches: Branch[]
  /** The selected branch, or null before one is picked. */
  selectedBranch: Branch | null
  /** Changes with every field choice: the editor of an earlier one is never reused. */
  selectionId: number
  /** Callback triggered when field selection changes. */
  onSelectedAliasChange: (alias: string) => void
  /** True if the selected branch is a multi-value relation. */
  isMulti: boolean
  /** Mode to apply to multi-value relation fields (replace, add, remove). */
  multiMode: BulkMultiRelMode
  /** Callback triggered when multi-value mode changes. */
  onMultiModeChange: (mode: BulkMultiRelMode) => void
  /** The configured value for bulk edit. */
  fieldValue: unknown
  /** Callback triggered when the field value changes. */
  onFieldValueChange: (value: unknown) => void
  /** True while the JSON typed in the field does not parse. */
  isInvalidJson: boolean
  /** False while there is no change to review, or the value is not ready. */
  canContinue: boolean
  /** Callback to close the bulk edit dialog. */
  onCancel: () => void
  /** Callback to move to the confirmation step. */
  onNext: () => void
}

/** Step 1: the field to update and its new value. */
export function BulkEditFormStep({
  editableBranches,
  selectedBranch,
  selectionId,
  onSelectedAliasChange,
  isMulti,
  multiMode,
  onMultiModeChange,
  fieldValue,
  onFieldValueChange,
  isInvalidJson,
  canContinue,
  onCancel,
  onNext,
}: BulkEditFormStepProps) {
  const { t: translate } = useTranslation()

  return (
    <div className="space-y-4 py-2">
      <div className="space-y-2">
        <Label>{translate("bulkEdit.field")}</Label>
        <Select value={selectedBranch?.alias ?? ""} onValueChange={onSelectedAliasChange}>
          <SelectTrigger aria-label={translate("bulkEdit.field")}>
            <SelectValue placeholder={translate("bulkEdit.pickField")} />
          </SelectTrigger>
          <SelectContent>
            {editableBranches.map((branch) => (
              <SelectItem key={branch.alias} value={branch.alias}>
                {branch.label ?? branch.alias}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {isMulti && (
        <div className="flex gap-2">
          {(["replace", "add", "remove"] as BulkMultiRelMode[]).map((mode) => (
            <Button
              key={mode}
              size="sm"
              variant={multiMode === mode ? "secondary" : "ghost"}
              aria-pressed={multiMode === mode}
              onClick={() => onMultiModeChange(mode)}
            >
              {translate(`bulkEdit.mode.${mode}`)}
            </Button>
          ))}
        </div>
      )}
      {selectedBranch && (
        <FieldEdit
          key={selectionId}
          branch={selectedBranch}
          value={fieldValue}
          onChange={onFieldValueChange}
        />
      )}
      {selectedBranch && isInvalidJson && (
        <p role="alert" className="text-xs text-status-danger-foreground">
          {translate("content.editor.json.error", { field: selectedBranch.label ?? selectedBranch.alias })}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          {translate("common.action.cancel")}
        </Button>
        <Button onClick={onNext} disabled={!canContinue}>
          {translate("common.next")}
        </Button>
      </DialogFooter>
    </div>
  )
}

/** Properties for the {@link BulkEditConfirmStep} component. */
export interface BulkEditConfirmStepProps {
  /** The field being written. */
  branch: Branch
  /** Relation mode for multi-value relations, null for every other field. */
  mode: BulkMultiRelMode | null
  /** The new value. */
  value: unknown
  /** True when the new value is empty. */
  isValueEmpty: boolean
  /** Every selected entry with its display name. */
  entries: ReadonlyArray<{ id: string; label: string }>
  /** Callback to return to the form. */
  onBack: () => void
  /** Callback to trigger execution of the bulk updates. */
  onConfirm: () => void
  /** True when the update request is in-flight. */
  isPending: boolean
}

/** How many entries the confirmation names before it only counts them. */
const SAMPLE_SIZE = 5

/** Step 2: what will change, and on which entries. */
export function BulkEditConfirmStep({
  branch,
  mode,
  value,
  isValueEmpty,
  entries,
  onBack,
  onConfirm,
  isPending,
}: BulkEditConfirmStepProps) {
  const { t: translate } = useTranslation()
  const fieldLabel = branch.label ?? branch.alias

  return (
    <div className="space-y-4 py-2">
      <p className="text-sm">{translate("bulkEdit.confirm", { count: entries.length })}</p>
      <div className="rounded-lg border border-border p-3 space-y-1">
        <p className="text-xs text-muted-foreground">
          {mode ? `${fieldLabel} · ${translate(`bulkEdit.mode.${mode}`)}` : fieldLabel}
        </p>
        {isValueEmpty ? (
          <p className="text-sm text-status-danger-foreground">
            {translate("bulkEdit.willClear", { field: fieldLabel })}
          </p>
        ) : (
          <div className="text-sm">
            <FieldDisplay branch={branch} value={value} />
          </div>
        )}
      </div>
      <ul className="text-sm text-muted-foreground list-disc list-inside space-y-0.5">
        {entries.slice(0, SAMPLE_SIZE).map((entry) => (
          <li key={entry.id} className="truncate">
            {entry.label}
          </li>
        ))}
        {entries.length > SAMPLE_SIZE && (
          <li className="text-xs">
            {translate("bulkEdit.andMore", { count: entries.length - SAMPLE_SIZE })}
          </li>
        )}
      </ul>
      <DialogFooter>
        <Button variant="outline" onClick={onBack}>
          {translate("common.action.back")}
        </Button>
        <Button onClick={onConfirm} disabled={isPending}>
          {translate("bulkEdit.apply", { count: entries.length })}
        </Button>
      </DialogFooter>
    </div>
  )
}

/**
 * Step 3: Displays progress loading state while bulk update request is running.
 */
export function BulkEditExecutingStep() {
  const { t: translate } = useTranslation()

  return (
    <div className="space-y-4 py-4">
      <p className="text-sm text-muted-foreground">{translate("bulkEdit.executing")}</p>
      <Progress value={undefined} className="animate-pulse" />
    </div>
  )
}

/**
 * Properties for the {@link BulkEditResultStep} component.
 */
export interface BulkEditResultStepProps {
  /** How the bulk update ended. */
  outcome: BulkEditOutcome
  /** List of entry IDs selected for update. */
  selectedIds: string[]
  /** Display name of an entry. */
  labelFor: (id: string) => string
  /** Slug of the schema seed being updated. */
  seedSlug: string
  /** Callback to return to the form, with the value kept, after a refusal. */
  onBack: () => void
  /** Callback to close the dialog. */
  onClose: () => void
}

/**
 * Step 4: what was written. Success counts and the failed entries with a report to download, the reasons of a
 * refused request, or a warning when the server never confirmed.
 */
export function BulkEditResultStep({
  outcome,
  selectedIds,
  labelFor,
  seedSlug,
  onBack,
  onClose,
}: BulkEditResultStepProps) {
  const { t: translate } = useTranslation()

  return (
    <div className="space-y-4 py-2">
      {outcome.kind === "unknown" && (
        <p role="alert" className="text-sm text-status-warning-foreground">{translate("bulkEdit.outcomeUnknown")}</p>
      )}
      {outcome.kind === "refused" && (
        <div role="alert" className="space-y-2">
          <p className="text-sm">{translate("bulkEdit.refused")}</p>
          <ul className="max-h-40 space-y-1 overflow-y-auto text-sm text-status-danger-foreground">
            {(outcome.reasons.length > 0 ? outcome.reasons : [translate("bulkEdit.requestFailed")]).map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
      {outcome.kind === "done" && outcome.failed.length === 0 && (
        <p className="text-sm text-status-live-foreground">
          {translate("bulkEdit.successAll", { count: outcome.updated })}
        </p>
      )}
      {outcome.kind === "done" && outcome.failed.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm">
            {translate("bulkEdit.successPartial", {
              updated: outcome.updated,
              total: selectedIds.length,
              failed: outcome.failed.length,
            })}
          </p>
          <div className="rounded-control border p-3 space-y-1 max-h-40 overflow-y-auto">
            {outcome.failed.map((failure) => (
              <p key={failure.id} className="text-xs text-status-danger-foreground truncate">
                {labelFor(failure.id)}: {failure.problem.detail}
              </p>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={() =>
              downloadCsv(`bulk-edit-failures-${seedSlug}.csv`, [
                ["id", "type", "detail"],
                ...outcome.failed.map((failure) => [failure.id, failure.problem.type, failure.problem.detail]),
              ])
            }>
            {translate("bulkEdit.downloadReport")}
          </Button>
        </div>
      )}
      <DialogFooter>
        {outcome.kind === "refused" && (
          <Button variant="outline" onClick={onBack}>
            {translate("common.action.back")}
          </Button>
        )}
        <Button onClick={onClose}>{translate("common.action.close")}</Button>
      </DialogFooter>
    </div>
  )
}
