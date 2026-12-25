// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isLocalizedBranch, SUBFIELD_DISALLOWED_TYPES, type Branch } from "@beechcms/core"
import { Label } from "@/components/ui/label"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { localeValue, localizedFieldState } from "@/lib/localized-value"
import { FieldEdit } from "../FieldEdit"
import { FieldLabelRow } from "../field-label-row"
import { LocaleBadge, MissingTranslationNote } from "../localization-marks"
import { RequiredMark } from "../required-mark"
import type { FieldLocalization } from "../types"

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
  /** Content language of the localized sub-fields; absent, their values are passed through as they are. */
  readonly localization?: FieldLocalization
}

/**
 * The labelled editors of a composite's sub-fields, shared by `group` and by each `repeater` row.
 * Each sub-field gets its label (hint as tooltip, required mark) and its own error line; a localized one shows
 * and edits the active language.
 */
export function SubFieldList({ fields, value, onChange, errors, disabled, readOnly, localization }: SubFieldListProps) {
  const editable = fields.filter((sub) => !SUBFIELD_DISALLOWED_TYPES.has(sub.type))
  return (
    <div className="space-y-3">
      {editable.map((sub) => {
        const labelText = sub.label || sub.alias
        const localized = localization && isLocalizedBranch(sub) ? localization : undefined
        const fieldValue = localized
          ? localeValue(sub, value[sub.alias], localized.activeLocale, localized.config)
          : value[sub.alias]
        // With one content language there is nothing to tell apart, so no badge and no missing note.
        const marked = localized && localized.config.locales.length > 1 ? localized : undefined
        const state = marked && localizedFieldState(sub, value[sub.alias], marked.activeLocale, marked.config)
        const copyFromDefault = localized && !readOnly && !disabled
          ? () => onChange(sub.alias, localeValue(sub, value[sub.alias], localized.config.defaultLocale, localized.config))
          : undefined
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
                {marked && <LocaleBadge locale={marked.activeLocale} />}
              </Label>
            }
          >
            <FieldEdit
              // Remount per language (TipTap and CodeMirror keep their own state); other sub-fields keep uploads alive.
              key={localized?.activeLocale}
              branch={sub}
              value={fieldValue}
              onChange={(next) => onChange(sub.alias, next)}
              disabled={disabled}
              readOnly={readOnly}
            />
            {marked && state?.isMissing && (
              <MissingTranslationNote
                locale={marked.activeLocale}
                copyFromLocale={state.copyFromLocale}
                onCopy={copyFromDefault}
              />
            )}
            {errors?.[sub.alias] && (
              <p className="text-xs text-status-danger-foreground">{errors[sub.alias]}</p>
            )}
          </FieldLabelRow>
        )
      })}
    </div>
  )
}
