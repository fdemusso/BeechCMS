// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isCompositeBranch, isConfidentialBranch, isLocalizedBranch, resolveClassification, type Branch } from "@beechcms/core"
import type { DateExpressionBranch } from "@/components/fields"
import { isBlankEditorValue } from "@/lib/localized-value"
import type { ApiFieldError } from "./localized-form"

/** What a template-mode form saves. */
export interface TemplateModeSubmission {
  readonly name: string
  readonly values: Record<string, unknown>
}

/** A template-mode save: errors the form shows on itself; `ok: false` without either was reported by the caller. */
export type TemplateModeSubmitResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly nameError?: string; readonly fieldErrors?: readonly ApiFieldError[] }

/**
 * The dialog edits a named set of pre-filled values (an entry template) instead of an entry: a name field, no required
 * field, no status, slug, drafts, delete, references or layout builder. Restricted fields are never shown.
 */
export interface EntryDialogTemplateMode {
  /** The name the form opens with; "" for a new template. */
  readonly name: string
  /** Alias-keyed values the form opens with, expressions as written; `undefined` while they load. */
  readonly values: Record<string, unknown> | undefined
  /** true when the template already exists (title only). */
  readonly isExisting: boolean
  /** false: confidential fields are not shown and never sent, so the server keeps what it stores (brief rule 7). */
  readonly showsConfidential: boolean
  readonly onSubmit: (submission: TemplateModeSubmission) => Promise<TemplateModeSubmitResult>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * The branches a template-mode form renders: restricted (hashed) fields never, confidential ones only when
 * `showsConfidential`; none required, sub-fields included; date fields flagged to take a typed date expression.
 * Sub-dates are not flagged: the server refuses date expressions inside a group.
 */
export function templateModeBranches(branches: readonly Branch[], showsConfidential: boolean): Branch[] {
  return branches
    .filter((branch) => resolveClassification(branch).storage !== "hash")
    .filter((branch) => showsConfidential || !isConfidentialBranch(branch))
    .map((branch): Branch => {
      const optional = { ...branch, requiredOnCreate: false, requiredOnUpdate: false }
      if (isCompositeBranch(branch) && branch.fields) {
        optional.fields = branch.fields.map((sub) => ({ ...sub, requiredOnCreate: false, requiredOnUpdate: false }))
      }
      if (branch.type !== "date") return optional
      const dateBranch: DateExpressionBranch = { ...optional, acceptsDateExpression: true }
      return dateBranch
    })
}

/**
 * The values a template-mode form saves (a template is partial, brief rule 6): the aliases in `setAliases` (opened with
 * or edited), without the editor's empty values, so clearing a field removes it from the template. A localized
 * dictionary keeps its non-empty locales and is removed when none is left.
 */
export function pickTemplateValues(
  branches: readonly Branch[],
  payload: Record<string, unknown>,
  setAliases: ReadonlySet<string>,
): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const branch of branches) {
    if (!setAliases.has(branch.alias) || !Object.hasOwn(payload, branch.alias)) continue
    const value = payload[branch.alias]
    if (isLocalizedBranch(branch) && isRecord(value)) {
      const filled = Object.entries(value).filter(([, localeValue]) => !isBlankEditorValue(branch, localeValue))
      if (filled.length > 0) values[branch.alias] = Object.fromEntries(filled)
    } else if (!isBlankEditorValue(branch, value) && !(Array.isArray(value) && value.length === 0)) {
      values[branch.alias] = value
    }
  }
  return values
}
