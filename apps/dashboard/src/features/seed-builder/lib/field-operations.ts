// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Branch, BranchType } from "@beechcms/core"

/** What a retype can target: a relation needs a target seed and a repeater or group needs sub-fields, neither of which a retype carries. */
export const RETYPE_TARGETS: BranchType[] = ["text", "richtext", "number", "boolean", "date", "json", "tags", "file"]

export type Operation = "rename" | "retype" | "drop"
export const OPERATIONS: Operation[] = ["rename", "retype", "drop"]

/** The stored operation, or the first one when the draft names something that no longer exists. */
export function asOperation(value: string): Operation {
  return OPERATIONS.find((operation) => operation === value) ?? "rename"
}

/** Mirrors the server's refusals, so an operation that would fail is disabled with the reason instead. */
export function blockedReasons(branch: Branch, displayNameAlias: string, t: (key: string) => string) {
  const reasons: Partial<Record<Operation, string>> = {}
  if (branch.alias === displayNameAlias) reasons.drop = t("seedBuilder.dangerZone.blocked.displayName")
  if (branch.type === "repeater") reasons.retype = t("seedBuilder.dangerZone.blocked.repeater")
  else if (branch.type === "group") reasons.retype = t("seedBuilder.dangerZone.blocked.group")
  else if (branch.type === "relation" && branch.multiple === true) reasons.retype = t("seedBuilder.dangerZone.blocked.multiRelation")
  else if (branch.localized === true) reasons.retype = t("seedBuilder.dangerZone.blocked.localized")
  return reasons
}
