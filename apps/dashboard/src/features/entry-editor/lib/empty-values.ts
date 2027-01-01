// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Branch } from "@beechcms/core"

/** What the rule reads of a branch; the entry editor's own branch type satisfies it too. */
type EmptyValueBranch = Pick<Branch, "type"> & { readonly fields?: unknown; readonly multiple?: unknown }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function emptySubFields(fields: readonly Branch[], record: unknown): unknown {
  if (!isRecord(record)) return record
  const sent: Record<string, unknown> = { ...record }
  for (const sub of fields) {
    if (Object.hasOwn(sent, sub.alias)) sent[sub.alias] = toSentEmptyValue(sub, sent[sub.alias])
  }
  return sent
}

/**
 * The value to send for a field the user left empty. The relation picker and the number input hold `null` then,
 * which a create refuses. `""` means "no value" to a create and `null` to an update, sub-fields of a group or a
 * repeater included. A multiple relation is sent as an empty list.
 */
export function toSentEmptyValue(branch: EmptyValueBranch, value: unknown): unknown {
  const fields = Array.isArray(branch.fields) ? (branch.fields as Branch[]) : []
  switch (branch.type) {
    case "relation":
      if (branch.multiple) return value === "" || value === null ? [] : value
      return value === null ? "" : value
    case "number":
      return value === null ? "" : value
    case "group":
      return emptySubFields(fields, value)
    case "repeater":
      return Array.isArray(value) ? value.map((item) => emptySubFields(fields, item)) : value
    default:
      return value
  }
}
