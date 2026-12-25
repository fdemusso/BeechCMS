// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { SortV as GripVertical, Trash2 } from '@/components/icons'
import type { Branch } from "@beechcms/core"
import { Button } from "@/components/ui/button"
import { useLatestRef } from "@/hooks/use-latest-ref"
import type { FieldLocalization } from "../../types"
import { SubFieldList } from "../sub-field-list"
import { withSubFieldValue } from "../sub-field-value"

/**
 * Properties for the {@link GenericItemRow} component.
 */
export interface GenericItemRowProps {
  /** Stable id used by dnd-kit's sortable context; the record itself has no identity. */
  id: string
  /** Sub-schema (leaf-type Branches) describing which fields render inside this item and how. */
  subBranches: Branch[]
  /** Current record for this item, keyed by sub-branch alias. */
  value: Record<string, unknown>
  /** Callback fired with the full updated record whenever any sub-field changes. */
  onChange: (next: Record<string, unknown>) => void
  /** Callback to request removal of this item. */
  onRemove: () => void
  /** Disable the remove button (e.g. minItems constraint reached). */
  disableRemove?: boolean
  /** Messages keyed by sub-field alias, already relative to this item (see errorsUnder). */
  errors?: Readonly<Record<string, string>>
  disabled?: boolean
  readOnly?: boolean
  /** Content language of the localized sub-fields. */
  localization?: FieldLocalization
}

/**
 * A single draggable item row for a `repeater` field being edited as content data
 * (as opposed to `BranchItemRow`, which edits a repeater's *schema*). Each item is
 * a plain record; its sub-fields are rendered by {@link SubFieldList}, which skips the
 * types a sub-field may not have.
 */
export function GenericItemRow({ id, subBranches, value, onChange, onRemove, disableRemove = false, errors, disabled, readOnly, localization }: GenericItemRowProps) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }

  // Patch a single sub-field alias, preserving the rest of the record. The merge starts from the latest
  // record, not the render-time one, so an async sub-field (file upload) cannot overwrite later edits.
  const latestRef = useLatestRef(value)
  function setField(alias: string, fieldValue: unknown) {
    latestRef.current = withSubFieldValue(subBranches, latestRef.current, alias, fieldValue, localization)
    onChange(latestRef.current)
  }

  return (
    <div ref={setNodeRef} style={style} className="rounded-lg border bg-background p-3 space-y-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="cursor-grab text-muted-foreground hover:text-foreground touch-none"
          title={t("fields.repeater.dragHandle")}
          aria-label={t("fields.repeater.dragHandle")}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <span className="flex-1 text-xs font-medium text-muted-foreground">{t("fields.repeater.item")}</span>
        <Button variant="ghost" size="sm" onClick={onRemove} disabled={disableRemove} title={t("fields.repeater.removeItem")} aria-label={t("fields.repeater.removeItem")}>
          <Trash2 className="h-4 w-4 text-status-danger-foreground" />
        </Button>
      </div>
      <SubFieldList
        fields={subBranches}
        value={value}
        onChange={setField}
        errors={errors}
        disabled={disabled}
        readOnly={readOnly}
        localization={localization}
      />
    </div>
  )
}
