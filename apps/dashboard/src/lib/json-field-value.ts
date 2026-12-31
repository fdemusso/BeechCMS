// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Branch } from "@beechcms/core"

/** What the parsing reads of a branch; the entry editor's own branch type satisfies it too. */
type JsonFieldBranch = Pick<Branch, "type"> & { readonly fields?: unknown }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function subFieldsOf(branch: JsonFieldBranch): readonly Branch[] {
  return Array.isArray(branch.fields) ? (branch.fields as Branch[]) : []
}

function parseText(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Not JSON yet: kept as typed, so the server reports it.
    return text
  }
}

function parseSubFields(fields: readonly Branch[], record: unknown): unknown {
  if (!isRecord(record)) return record
  const parsed: Record<string, unknown> = { ...record }
  for (const sub of fields) {
    const text = parsed[sub.alias]
    if (sub.type !== "json" || typeof text !== "string") continue
    parsed[sub.alias] = text.trim() ? parseText(text) : ""
  }
  return parsed
}

/**
 * The value to send for a field. The JSON editor emits text and the API takes only the parsed value, so a `json`
 * field, and the `json` sub-fields of a group or a repeater, are parsed here. A blank `json` field is `emptyJson`.
 */
export function parseJsonFieldValue(branch: JsonFieldBranch, value: unknown, emptyJson: unknown): unknown {
  switch (branch.type) {
    case "json":
      if (value === undefined || value === null) return emptyJson
      if (typeof value !== "string") return value
      return value.trim() ? parseText(value) : emptyJson
    case "group":
      return parseSubFields(subFieldsOf(branch), value)
    case "repeater":
      return Array.isArray(value) ? value.map((item) => parseSubFields(subFieldsOf(branch), item)) : value
    default:
      return value
  }
}

/** True when `value` is text the JSON editor holds that does not parse. Blank text is not invalid: it is empty. */
export function isInvalidJsonText(value: unknown): boolean {
  if (typeof value !== "string" || !value.trim()) return false
  try {
    JSON.parse(value)
    return false
  } catch {
    return true
  }
}

/**
 * True when a field edited as JSON text, or one sub-field of a composite, holds text that does not parse. Tags
 * count too: without declared options they are typed in the JSON editor, which keeps the text while it is invalid.
 */
export function hasInvalidJsonText(branch: JsonFieldBranch, value: unknown): boolean {
  switch (branch.type) {
    case "json":
    case "tags":
      return isInvalidJsonText(value)
    case "group":
      return isRecord(value) && subFieldsOf(branch).some((sub) => hasInvalidJsonText(sub, value[sub.alias]))
    case "repeater":
      return Array.isArray(value) && value.some((item) => hasInvalidJsonText({ type: "group", fields: branch.fields }, item))
    default:
      return false
  }
}
