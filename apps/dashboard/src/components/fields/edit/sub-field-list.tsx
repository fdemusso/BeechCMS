// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { SUBFIELD_DISALLOWED_TYPES, type Branch } from "@beechcms/core"
import { Label } from "@/components/ui/label"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { FieldEdit } from "../FieldEdit"
import { FieldLabelRow } from "../field-label-row"
import { RequiredMark } from "../required-mark"

export interface SubFieldListProps {
  /** Declared sub-fields; those of a type in SUBFIELD_DISALLOWED_TYPES are skipped. */
  readonly fields: readonly Branch[]
  /** The composite's current record, keyed by sub-field alias. */
  readonly value: Readonly<Record<string, unknown>>
  /** Fired with one sub-field's new value; the caller merges it into the record. */
  readonly onChange: (alias: string, value: unknown) => void
  /** Messages keyed by sub-field alias (already relative, see errorsUnder). */
  readonly errors?: Readonly<Record<string, string>>
  readonly disabled?: boolean
  readonly readOnly?: boolean
}

/**
 * The labelled editors of a composite's sub-fields, shared by `group` and by each `repeater` row.
 * Each sub-field gets its label (hint as tooltip, required mark) and its own error line.
 */
export function SubFieldList({ fields, value, onChange, errors, disabled, readOnly }: SubFieldListProps) {
  const editable = fields.filter((sub) => !SUBFIELD_DISALLOWED_TYPES.has(sub.type))
  return (
    <div className="space-y-3">
      {editable.map((sub) => {
        const labelText = sub.label || sub.alias
        return (
          <FieldLabelRow
            key={sub.id}
            label={
              <Label className="flex items-center gap-1 text-xs">
                {sub.hint ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-help">{labelText}</span>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="max-w-64">
                      {sub.hint}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  labelText
                )}
                {sub.requiredOnCreate === true && <RequiredMark className="inline size-3 text-status-danger-foreground" />}
              </Label>
            }
          >
            <FieldEdit
              branch={sub}
              value={value[sub.alias]}
              onChange={(next) => onChange(sub.alias, next)}
              disabled={disabled}
              readOnly={readOnly}
            />
            {errors?.[sub.alias] && (
              <p className="text-xs text-status-danger-foreground">{errors[sub.alias]}</p>
            )}
          </FieldLabelRow>
        )
      })}
    </div>
  )
}
