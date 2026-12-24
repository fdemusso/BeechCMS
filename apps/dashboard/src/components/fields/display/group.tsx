// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { isEffectivelyEmpty, isGroupValueEmpty, type Branch } from "@beechcms/core"
import type { FieldDisplayProps } from "../types"
import { MediaDisplay } from "./media"

/** True for a plain object, the only shape a group value may have. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Table summary of a `group`: the first filled file sub-field as a thumbnail, then the first filled
 * text sub-field. A group with neither shows how many sub-fields are filled. Never raw JSON.
 */
export function GroupDisplay({ branch, value, options }: FieldDisplayProps) {
  const { t } = useTranslation()
  const subFields = branch.fields ?? []

  if (!isRecord(value) || isGroupValueEmpty(value, subFields)) {
    return <div className="text-muted-foreground">-</div>
  }

  const isFilled = (sub: Branch) => !isEffectivelyEmpty(value[sub.alias], sub.type)
  const file = subFields.find((sub) => sub.type === "file" && isFilled(sub))
  const text = subFields.find((sub) => sub.type === "text" && typeof value[sub.alias] === "string" && isFilled(sub))

  if (!file && !text) {
    const count = subFields.filter((sub) => isFilled(sub) && !(sub.type === "boolean" && value[sub.alias] === false)).length
    return <span className="text-sm text-muted-foreground">{t("fields.group.filledCount", { count })}</span>
  }

  const maxLength = options?.maxLength
  const textValue = text ? (value[text.alias] as string) : ""
  return (
    <div className="flex min-w-0 items-center gap-2">
      {file && <MediaDisplay branch={file} value={value[file.alias]} />}
      {text && (
        <span className="truncate text-sm">
          {maxLength !== undefined && textValue.length > maxLength ? `${textValue.slice(0, maxLength)}…` : textValue}
        </span>
      )}
    </div>
  )
}
