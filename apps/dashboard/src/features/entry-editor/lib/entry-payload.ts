// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** What the entry editor's form starts from, and what it sends. Pure: no React, no I/O. */

import {
  deriveEntrySlug,
  hasLocalizedSubFields,
  isLocalizedBranch,
  resolveLocalizedFields,
  type Branch,
  type LocaleConfig,
  type Seed,
} from "@beechcms/core"
import { isInvalidJsonText, parseJsonFieldValue } from "@/lib/json-field-value"
import { buildCompositePatch } from "./localized-composites"
import { buildLocalizedPatch, findInvalidLocalizedJson, type TouchedLocales } from "./localized-form"
import { omitUntouchedMaskedFields } from "./masked-fields"

export interface EditorBranch {
  alias: string
  label: string
  type: string
  [key: string]: unknown
}

/** The seed's branches as the form reads them. */
export function editorBranches(branches: readonly Branch[]): EditorBranch[] {
  return branches as unknown as EditorBranch[]
}

function createEmptyRichtextDoc(): Record<string, unknown> {
  return {
    type: "doc",
    content: [{ type: "paragraph" }],
  }
}

export function createInitialFormData(branches: EditorBranch[]): Record<string, unknown> {
  const initial: Record<string, unknown> = {}
  for (const branch of branches) {
    // The server applies defaults only to absent fields, and the form sends every field: prefill them here.
    if (branch.default !== undefined) {
      initial[branch.alias] = branch.default
    } else if (branch.type === "boolean") {
      initial[branch.alias] = false
    } else if (branch.type === "richtext") {
      initial[branch.alias] = createEmptyRichtextDoc()
    } else if (branch.type === "relation") {
      initial[branch.alias] = branch.multiple ? [] : null
    } else {
      initial[branch.alias] = ""
    }
  }
  return initial
}

export function getInitialStatus(
  defaultValues?: Record<string, unknown>,
  isDraftContext?: boolean
): string {
  if (
    defaultValues &&
    Object.hasOwn(defaultValues, "status") &&
    typeof defaultValues.status === "string" &&
    defaultValues.status
  ) {
    return defaultValues.status
  }
  return isDraftContext ? "draft" : "published"
}

export function prepareSubmissionPayload({
  branches,
  formData,
  slug,
  status,
}: {
  branches: EditorBranch[]
  formData: Record<string, unknown>
  slug: string
  status: string
}): Record<string, unknown> {
  const processed: Record<string, unknown> = {}

  for (const branch of branches) {
    if (!Object.hasOwn(formData, branch.alias)) continue
    const value = formData[branch.alias]
    if (branch.type === "relation" && value === "") {
      processed[branch.alias] = branch.multiple ? [] : null
    } else if (value !== undefined || branch.type === "json") {
      // An entry stores an object for a blank json field, never null.
      processed[branch.alias] = parseJsonFieldValue(branch as unknown as Branch, value, {})
    }
  }

  return {
    slug: slug.trim() || null,
    status: status.trim() || "published",
    ...processed,
  }
}

export function validateEntryJsonFields(
  branches: EditorBranch[],
  formData: Record<string, unknown>
): { isValid: true } | { isValid: false; errorFieldLabel: string } {
  for (const branch of branches) {
    if (branch.type !== "json") continue
    const value = Object.hasOwn(formData, branch.alias) ? formData[branch.alias] : undefined
    if (isInvalidJsonText(value)) return { isValid: false, errorFieldLabel: branch.label }
  }
  return { isValid: true }
}

/** The form as it is when it is saved. */
export interface EntryForm {
  branches: readonly Branch[]
  isCreate: boolean
  slug: string
  status: string
  formData: Record<string, unknown>
  /** The server values the form opened with: composites send only the languages that differ from them. */
  openedValues: Record<string, unknown>
  touchedLocales: TouchedLocales
  /** Absent when the seed holds no localized content. */
  localeConfig: LocaleConfig | undefined
}

/**
 * Non-localized branches keep today's payload rules; localized ones send only the touched locales, and localized
 * sub-fields only the changed ones (patch semantics).
 */
function buildFormPayload({ branches, slug, status, formData, openedValues, touchedLocales, localeConfig }: EntryForm) {
  const payload = prepareSubmissionPayload({
    branches: editorBranches(localeConfig ? branches.filter((branch) => !isLocalizedBranch(branch)) : branches),
    formData,
    slug,
    status,
  })
  if (!localeConfig) return payload
  for (const branch of branches.filter(hasLocalizedSubFields)) {
    if (!Object.hasOwn(payload, branch.alias)) continue
    payload[branch.alias] = buildCompositePatch(branch, payload[branch.alias], openedValues[branch.alias], localeConfig)
  }
  return { ...payload, ...buildLocalizedPatch(branches, formData, touchedLocales, localeConfig) }
}

/** The body of a live save. An existing entry leaves out the masked fields nobody touched. */
export function buildEntryPayload(form: EntryForm): Record<string, unknown> {
  const payload = buildFormPayload(form)
  return form.isCreate ? payload : omitUntouchedMaskedFields(payload, form.branches, form.formData, form.openedValues)
}

/** The body of a draft save: without the envelope a draft does not hold. */
export function buildDraftPayload(form: EntryForm): Record<string, unknown> {
  const { slug: _slug, status: _status, ...values } = buildEntryPayload(form)
  return values
}

/** The label of the first json field, or touched json translation, that holds invalid JSON; null when there is none. */
export function findInvalidJsonLabel({ branches, formData, touchedLocales, localeConfig }: EntryForm): string | null {
  const validation = validateEntryJsonFields(editorBranches(branches), formData)
  if (!validation.isValid) return validation.errorFieldLabel
  const translation = localeConfig ? findInvalidLocalizedJson(branches, formData, touchedLocales, localeConfig) : null
  return translation && `${translation.label} (${translation.locale.toUpperCase()})`
}

/**
 * The slug of a new entry, from the values typed so far: the form has no slug field. Slugs are global, never
 * translated (brief §5), so a localized source feeds it from its default locale.
 */
export function newEntrySlug(seed: Seed, formData: Record<string, unknown>, localeConfig: LocaleConfig | undefined): string {
  return deriveEntrySlug(seed, localeConfig ? resolveLocalizedFields(seed, formData, localeConfig) : formData)
}
