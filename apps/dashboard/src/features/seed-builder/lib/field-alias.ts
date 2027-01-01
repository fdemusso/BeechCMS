// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { BRANCH_ALIAS_RE, branchColumnConflict, isCompositeBranch, reservedBranchAliasReason } from "@beechcms/core"
import type { Branch, BranchType, Seed } from "@beechcms/core"
import { slugifyLabel } from "./seed-slug"

/** The parts of the content type, besides its fields, that decide which column names the engine keeps for itself. */
export type AliasContext = Pick<Seed, "slug" | "allowDrafts">

/**
 * Derives a field alias (a SQL column name) from its name: snake_case, starting with a letter, never a
 * reserved word, never one that a field of `branches` has or that the engine needs next to them. `type` is the new
 * field's, since some names are taken only for a searchable text. Collisions get `_2`, `_3`, … An unusable name gives "".
 */
export function deriveAlias(name: string, type: BranchType, branches: readonly Branch[], context: AliasContext): string {
  let base = slugifyLabel(name)
  if (!base) return ""
  if (!/^[a-z]/.test(base)) base = `f_${base}`

  const isFree = (alias: string) => {
    const candidate: Branch = { id: "", alias, label: name, type }
    return aliasIssue(candidate, [...branches, candidate], context) === null
  }

  if (isFree(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}_${n}`
    if (isFree(candidate)) return candidate
  }
}

/** Why a field cannot be saved yet, as an i18n key suffix under `seedBuilder.branchEditor.issues`. */
export type BranchIssue = "alias" | "reserved" | "duplicate" | "target" | "subFields"

/** SQLite ignores the case of a column name, so `Price` and `price` are one field. */
function aliasIssue(branch: Branch, branches: readonly Branch[], context: AliasContext): BranchIssue | null {
  if (!BRANCH_ALIAS_RE.test(branch.alias)) return "alias"
  if (reservedBranchAliasReason(branch.alias)) return "reserved"
  if (branchColumnConflict(branch, { ...context, branches: [...branches] })) return "reserved"
  const column = branch.alias.toLowerCase()
  if (branches.some((other) => other !== branch && other.alias.toLowerCase() === column)) return "duplicate"
  return null
}

/** The first reason `branch` is incomplete, or null. `branches` is the whole list, to spot names that collide. */
export function branchIssue(branch: Branch, branches: readonly Branch[], context: AliasContext): BranchIssue | null {
  const issue = aliasIssue(branch, branches, context)
  if (issue) return issue
  if (branch.type === "relation" && !branch.targetSeed) return "target"
  if (isCompositeBranch(branch) && hasIncompleteSubFields(branch)) return "subFields"
  return null
}

/** Mirrors seed validation Fatal 10/10b: a group needs sub-fields, and every sub-field alias must be valid and unique. */
function hasIncompleteSubFields(branch: Branch): boolean {
  const subFields = branch.fields ?? []
  if (branch.type === "group" && subFields.length === 0) return true
  const aliases = new Set<string>()
  for (const sub of subFields) {
    if (!BRANCH_ALIAS_RE.test(sub.alias) || aliases.has(sub.alias)) return true
    aliases.add(sub.alias)
  }
  return false
}
