// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isCompositeBranch, LOCALIZABLE_BRANCH_TYPES, resolveClassification } from "@beechcms/core"
import type { Branch } from "@beechcms/core"

/** Why a text / richtext / json branch cannot be localized; mirrors seed-validation Fatal 17. */
export type LocalizationBlocker = "classification" | "container-classification"

/**
 * The reason `branch` cannot carry `localized: true`, or `null` when it can (the type check is the caller's).
 * `container` is the group or repeater `branch` is a sub-field of; absent for a top-level branch.
 */
export function localizationBlocker(branch: Branch, container?: Branch): LocalizationBlocker | null {
  if (resolveClassification(container ?? branch).storage === "plain") return null
  return container ? "container-classification" : "classification"
}

/**
 * Drops `localized: true` from a branch, and from its sub-fields, where a type or classification change made it
 * ineligible, since `PUT /api/seeds` would refuse the whole seed (Fatal 17). Returns `branch` itself when nothing
 * changes.
 */
export function withoutIneligibleLocalized(branch: Branch, container?: Branch): Branch {
  let next = branch
  const isEligible = LOCALIZABLE_BRANCH_TYPES.has(branch.type) && localizationBlocker(branch, container) === null
  if (branch.localized === true && !isEligible) {
    next = { ...branch }
    delete next.localized
  }
  if (!isCompositeBranch(next) || !next.fields) return next
  const composite = next
  const current = next.fields
  const fields = current.map((field) => withoutIneligibleLocalized(field, composite))
  return fields.some((field, index) => field !== current[index]) ? { ...composite, fields } : composite
}
