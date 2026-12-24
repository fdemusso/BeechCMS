// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useRef } from "react"
import { useTranslation } from "react-i18next"
import type { FieldEditProps } from "../types"
import { SubFieldList } from "./sub-field-list"

/** True for a plain object, the only shape a group value may have. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Editor for `group`-type fields: one panel with the declared sub-fields. The group's own label comes
 * from the Entry Editor row. Emptying every sub-field is not collapsed to `null` here; the server does that.
 */
export function GroupEdit({ branch, value, onChange, errors, disabled, readOnly }: FieldEditProps) {
  const { t } = useTranslation()
  const current = isRecord(value) ? value : {}
  const subFields = branch.fields ?? []
  // A sub-field's handler may fire after an async step (a file upload); merging into the render-time
  // object would drop whatever was typed meanwhile, so the merge starts from the latest value.
  const latest = useRef(current)
  latest.current = current

  function setSubField(alias: string, next: unknown) {
    latest.current = { ...latest.current, [alias]: next }
    onChange(latest.current)
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3">
      {subFields.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("fields.group.empty")}</p>
      ) : (
        <SubFieldList
          fields={subFields}
          value={current}
          onChange={setSubField}
          errors={errors}
          disabled={disabled}
          readOnly={readOnly}
        />
      )}
    </div>
  )
}
