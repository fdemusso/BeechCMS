// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { DatePickerInput } from "@/components/ui/date-picker-input"
import type { DateExpressionBranch, FieldEditProps } from "../types"

/** A grammar token of the template date expressions, shown as the placeholder example. */
const DATE_EXPRESSION_EXAMPLE = "{{today+7}}"

/**
 * Editor for `date` typed fields: thin wrapper around {@link DatePickerInput}
 * binding the field's string value (or `null`) directly to the picker.
 */
export function DateEdit({ branch, value, onChange }: FieldEditProps) {
  const { t } = useTranslation()
  const acceptsExpression = (branch as DateExpressionBranch).acceptsDateExpression === true
  // dateFormat: uses DEFAULT_DATE_FORMAT until this component moves to features/fields in Phase B1
  return (
    <DatePickerInput
      id={branch.alias}
      value={value as string | null}
      onChange={onChange}
      acceptsExpression={acceptsExpression}
      placeholder={
        acceptsExpression
          ? t("content.editor.templateMode.datePlaceholder", { example: DATE_EXPRESSION_EXAMPLE })
          : t("content.editor.selectDate", "Seleziona una data")
      }
    />
  )
}
